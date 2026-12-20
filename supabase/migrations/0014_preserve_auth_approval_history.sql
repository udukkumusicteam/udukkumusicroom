-- These two approval references participate in row-level integrity CHECK constraints.
-- ON DELETE SET NULL would violate those checks when an approving Auth account is removed.
-- Preserve the approver UUID as historical attribution without making the Auth row undeletable.
alter table public.invoice_adjustments
  drop constraint if exists invoice_adjustments_approved_by_fkey;

alter table public.participants
  drop constraint if exists participants_active_exception_approved_by_fkey;
