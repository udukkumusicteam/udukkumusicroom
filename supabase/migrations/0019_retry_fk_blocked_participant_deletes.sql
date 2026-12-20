-- Replace the traversal-depth delete order with a retrying FK-safe purge.
create or replace function public.delete_participant_completely_v1(_participant_id uuid, _confirmation_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_item record;
  v_fk record;
  v_parent_table text;
  v_child_table text;
  v_fk_join text;
  v_pk_json text;
  v_pk_join text;
  v_rows jsonb;
  v_child_pk jsonb;
  v_sql text;
  v_deleted_count integer;
  v_progress boolean;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required.' using errcode='42501';
  end if;
  select p.participant_code into v_code
  from public.participants p
  where p.participant_id = _participant_id
  for update;
  if v_code is null then
    raise exception 'Participant was not found.' using errcode='P0002';
  end if;
  if btrim(coalesce(_confirmation_code,'')) <> v_code then
    raise exception 'Confirmation code does not match the participant ID.' using errcode='22023';
  end if;

  create temporary table pg_temp._participant_purge_queue (
    relid oid not null,
    row_key jsonb not null,
    depth integer not null,
    scanned boolean not null default false,
    primary key (relid, row_key)
  ) on commit drop;
  create temporary table pg_temp._participant_purge_delete (
    relid oid not null,
    row_key jsonb not null,
    depth integer not null,
    primary key (relid, row_key)
  ) on commit drop;

  insert into pg_temp._participant_purge_queue(relid,row_key,depth)
  values ('public.participants'::regclass, jsonb_build_object('participant_id',_participant_id), 0);

  -- Discover all referencing rows recursively using catalogued foreign keys.
  -- Every relation and column name comes from PostgreSQL catalogs and is quoted.
  loop
    select q.relid,q.row_key,q.depth into v_item
    from pg_temp._participant_purge_queue q where not q.scanned
    order by q.depth
    limit 1;
    exit when not found;
    update pg_temp._participant_purge_queue set scanned=true where relid=v_item.relid and row_key=v_item.row_key;
    insert into pg_temp._participant_purge_delete(relid,row_key,depth)
    values(v_item.relid,v_item.row_key,v_item.depth) on conflict do nothing;

    select format('%I.%I',ns.nspname,pc.relname) into v_parent_table
    from pg_class pc join pg_namespace ns on ns.oid=pc.relnamespace where pc.oid=v_item.relid;

    for v_fk in
      select c.oid,c.conrelid,c.conkey,c.confkey,cc.relname as child_name
      from pg_constraint c
      join pg_class cc on cc.oid=c.conrelid
      join pg_namespace cn on cn.oid=cc.relnamespace
      where c.contype='f' and c.confrelid=v_item.relid and cn.nspname='public'
        and cc.relkind in ('r','p')
    loop
      select format('%I.%I','public',v_fk.child_name) into v_child_table;
      select string_agg(format('ch.%I = par.%I',ca.attname,pa.attname),' and ' order by k.ord)
      into v_fk_join
      from unnest(v_fk.conkey) with ordinality k(attnum,ord)
      join unnest(v_fk.confkey) with ordinality r(attnum,ord) using(ord)
      join pg_attribute ca on ca.attrelid=v_fk.conrelid and ca.attnum=k.attnum
      join pg_attribute pa on pa.attrelid=v_item.relid and pa.attnum=r.attnum;

      select string_agg(format('%L,to_jsonb(ch.%I)',a.attname,a.attname),', ' order by k.ord)
      into v_pk_json
      from pg_index ix
      join unnest(ix.indkey) with ordinality k(attnum,ord) on true
      join pg_attribute a on a.attrelid=v_fk.conrelid and a.attnum=k.attnum
      where ix.indrelid=v_fk.conrelid and ix.indisprimary;
      if v_pk_json is null then
        raise exception 'Cannot safely erase dependent table % because it has no primary key.',v_child_table;
      end if;
      v_sql := format(
        'select coalesce(jsonb_agg(jsonb_build_object(%s)), ''[]''::jsonb) from %s ch join jsonb_populate_record(null::%s,$1) par on %s',
        v_pk_json,v_child_table,v_parent_table,v_fk_join
      );
      execute v_sql into v_rows using v_item.row_key;
      for v_child_pk in select value from jsonb_array_elements(v_rows)
      loop
        insert into pg_temp._participant_purge_queue(relid,row_key,depth)
        values(v_fk.conrelid,v_child_pk,v_item.depth+1)
        on conflict(relid,row_key) do nothing;
      end loop;
    end loop;
  end loop;

  -- Delete rows in dependency order rather than relying on traversal depth.
  -- Directly linked rows can share a depth despite one referencing the other.
  -- A blocked FK delete is rolled back to a savepoint and retried after child rows.
  loop
    v_progress := false;
    for v_item in select relid,row_key,depth from pg_temp._participant_purge_delete order by depth desc loop
      select format('%I.%I',ns.nspname,pc.relname) into v_child_table
      from pg_class pc join pg_namespace ns on ns.oid=pc.relnamespace where pc.oid=v_item.relid;
      select string_agg(format('t.%I = k.%I',a.attname,a.attname),' and ' order by x.ord)
      into v_pk_join
      from pg_index ix
      join unnest(ix.indkey) with ordinality x(attnum,ord) on true
      join pg_attribute a on a.attrelid=v_item.relid and a.attnum=x.attnum
      where ix.indrelid=v_item.relid and ix.indisprimary;
      v_sql := format('delete from %s t using jsonb_populate_record(null::%s,$1) k where %s',v_child_table,v_child_table,v_pk_join);
      begin
        execute v_sql using v_item.row_key;
        get diagnostics v_deleted_count = row_count;
        delete from pg_temp._participant_purge_delete where relid=v_item.relid and row_key=v_item.row_key;
        if v_deleted_count > 0 then v_progress := true; end if;
      exception when foreign_key_violation then
        -- A child is still present; retry this row after other candidates.
        null;
      end;
    end loop;
    exit when not exists(select 1 from pg_temp._participant_purge_delete);
    if not v_progress then
      raise exception 'Participant data cannot be fully erased because dependent rows remain. No participant rows were deleted.' using errcode='23503';
    end if;
  end loop;

  return true;
end;
$$;
revoke all on function public.delete_participant_completely_v1(uuid,text) from public,anon,authenticated;
