-- Customer review profiles managed by the dealership in Admin -> Customer Profiles.
-- One row per profile shown in the site-wide review section and on /reviews/<slug> pages.
create table if not exists public.customer_profiles (
  id          bigint generated always as identity primary key,
  slug        text not null unique,
  name        text not null,
  location    text not null default '',
  topic       text not null default '',
  rating      int  not null default 5 check (rating between 1 and 5),
  body        text not null,
  photo_url   text not null default '',
  highlights  text not null default '',
  review_date date not null default current_date,
  status      text not null default 'published' check (status in ('published', 'draft')),
  verified    boolean not null default false,
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.customer_profiles enable row level security;
drop policy if exists "customer_profiles: public read published" on public.customer_profiles;
create policy "customer_profiles: public read published" on public.customer_profiles
  for select using (status = 'published');

insert into public.customer_profiles (slug, name, location, topic, rating, body, photo_url, highlights, review_date, status, sort_order) values
  ('marcus-bennett', 'Marcus Bennett', 'Dallas, Texas', 'Quality & condition', 5, '“I honestly could not have asked for a better car. The paintwork gleams, the interior looks almost new, and everything works exactly as it should.”', '/assets/reviews/profiles-photos/marcus-bennett.jpg', 'Paintwork gleams and the interior looks almost new|Everything works exactly as it should|Prepared with pride — a joy to drive', '2026-11-18', 'published', 1),
  ('sofia-ramirez', 'Sofia Ramirez', 'Phoenix, Arizona', 'Smooth buying process', 5, '“I was nervous buying without visiting, but I love how patiently this dealer explains everything. Every step was clear before I paid — no surprises at all.”', '/assets/reviews/profiles-photos/sofia-ramirez.jpg', 'Love how patiently this dealer explains everything|Every document arrived in order, each step explained before payment|No surprises from start to finish', '2026-12-03', 'published', 2),
  ('james-whitfield', 'James Whitfield', 'Atlanta, Georgia', 'Delivery service', 5, '“First-class delivery from start to finish. The driver called ahead, arrived on time to my driveway, and patiently went through all the paperwork with me.”', '/assets/reviews/profiles-photos/james-whitfield.jpg', 'Driver called ahead and arrived right on time|Car brought straight to my driveway|Paperwork explained patiently — never rushed', '2026-11-27', 'published', 3),
  ('amara-okafor', 'Amara Okafor', 'Houston, Texas', 'Communication & support', 5, '“The communication was wonderful. Every question got a clear, kind reply the same day, and I never felt ignored or rushed. That peace of mind meant everything.”', '/assets/reviews/profiles-photos/amara-okafor.jpg', 'Clear, kind replies the same day to every question|Inspection and paperwork explained simply|Never ignored or rushed — real peace of mind', '2026-12-09', 'published', 4),
  ('daniel-kowalski', 'Daniel Kowalski', 'Chicago, Illinois', 'Arrived in excellent condition', 5, '“After the long journey from Texas, it arrived absolutely spotless inside and out — just as described, right down to the handbook and spare key.”', '/assets/reviews/profiles-photos/daniel-kowalski.jpg', 'Arrived absolutely spotless after the long journey|Inside and out exactly as it left Texas|Handbook and spare key included as described', '2026-11-21', 'published', 5),
  ('emily-hart', 'Emily Hart', 'Denver, Colorado', 'Price & overall experience', 4, '“The website made comparing cars easy, and the price beat two local dealers with nothing added. We even ordered a bicycle for my daughter — it arrived safely too. Four stars only because paperwork took an extra day.”', '/assets/reviews/profiles-photos/emily-hart.jpg', 'Website made comparing cars and prices easy|Sharper price than two local dealers, nothing added at the last minute|Bicycle for my daughter arrived safely too|Paperwork took an extra day — with updates throughout', '2026-11-14', 'published', 6),
  ('lars-johansson', 'Lars Johansson', 'Gothenburg, Sweden', 'Professional service', 5, '“Buying a car from another continent sounded complicated, but DM Motor Group made it feel effortless. The export paperwork and shipping updates were handled professionally, and the car reached Sweden exactly as presented.”', '/assets/reviews/profiles-photos/lars-johansson.jpg', 'Effortless buying from another continent|Export paperwork and shipping updates handled professionally|Car reached Sweden exactly as presented — every promise kept', '2026-11-30', 'published', 7),
  ('priya-nair', 'Priya Nair', 'Austin, Texas', 'Delivery timing', 4, '“It arrived four days later than first estimated, so I knocked off one star. But they kept me updated, answered right away, and the car is lovely.”', '/assets/reviews/profiles-photos/priya-nair.jpg', 'Arrived four days later than the first estimate|Messages answered right away while waiting|Delighted with the car overall — allow a little buffer on timing', '2026-12-06', 'published', 8),
  ('oliver-thompson', 'Oliver Thompson', 'Nashville, Tennessee', 'Matched the online listing', 5, '“I checked it against the photos and video piece by piece — same marks, same mileage, absolutely nothing hidden. That honesty earned my complete trust.”', '/assets/reviews/profiles-photos/oliver-thompson.jpg', 'Checked against listing photos and video piece by piece|Same marks, mileage and specification — nothing hidden|Honest dealing that earns complete trust', '2026-11-25', 'published', 9),
  ('charlotte-dubois', 'Charlotte Dubois', 'Lyon, France', 'Buying & delivery experience', 5, '“Everything ran smoothly from first enquiry to the keys in my hand — honest photos, clear pricing and careful delivery. DM will be my first call for my next car.”', '/assets/reviews/profiles-photos/charlotte-dubois.jpg', 'Smooth from first enquiry to handover|Honest photos and clear pricing|Follow-up afterwards — and my first call for the next car', '2026-12-01', 'published', 10)
on conflict (slug) do nothing;
