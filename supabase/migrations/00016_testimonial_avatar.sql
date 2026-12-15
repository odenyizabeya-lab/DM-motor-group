-- Optional profile-picture URL for customer reviews submitted from the website.
-- The review system works without this column (initials avatars are used);
-- run this in the Supabase SQL editor to enable customer photo URLs.
alter table public.testimonials
  add column if not exists avatar_url text not null default '';
