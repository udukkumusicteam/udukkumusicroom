-- Batch code is assigned by a BEFORE INSERT trigger for authenticated team users.
-- nextval() checks sequence privileges using the invoking role. Grant only USAGE,
-- the privilege needed to call nextval(), instead of making the trigger
-- SECURITY DEFINER.
grant usage on sequence public.umr_batch_code_seq to authenticated;
