-- Admin-controlled "Verified Purchase" flag for customer profiles.
-- Safe to run whether or not 00017 already included the column.
alter table public.customer_profiles
  add column if not exists verified boolean not null default false;
