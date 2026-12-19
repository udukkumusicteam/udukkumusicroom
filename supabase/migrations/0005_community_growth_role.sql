-- Add the dedicated Community/Growth team role.
-- Kept separate from later migrations so PostgreSQL can commit the enum value first.
alter type public.app_role add value if not exists 'community_growth';
