-- Link submitted testimonials to the exact vehicle they were written for,
-- and support a review topic. Reviews never mix between vehicles:
-- the website filters vehicle pages by vehicle_slug (or legacy vehicle_label).
alter table public.testimonials
  add column if not exists vehicle_slug text not null default '',
  add column if not exists topic text not null default '';
create index if not exists idx_testimonials_vehicle_slug on public.testimonials (vehicle_slug);
