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
  ('marcus-bennett', 'Marcus Bennett', 'Dallas, Texas', 'Quality & condition', 5, '“The car was exactly as clean as the photos suggested — paint, interior and tyres all matched what I’d seen in the walkaround video. It drives beautifully and feels properly looked after. I’m very happy with the quality for the money.”', '/assets/reviews/profiles-photos/marcus-bennett.jpg', 'Paint, interior and tyres matched the listing photos and walkaround video|Car drives beautifully and feels properly looked after|Very happy with the quality for the money', '2026-11-18', 'published', 1),
  ('sofia-ramirez', 'Sofia Ramirez', 'Phoenix, Arizona', 'Smooth buying process', 5, '“I was a bit nervous buying a car without visiting in person, but the whole process was straightforward. Every document arrived in order, each step was explained before I paid anything, and there were no surprises at all from start to finish.”', '/assets/reviews/profiles-photos/sofia-ramirez.jpg', 'Every document arrived in order|Each step explained before any payment was made|No surprises from start to finish', '2026-12-03', 'published', 2),
  ('james-whitfield', 'James Whitfield', 'Atlanta, Georgia', 'Delivery service', 5, '“The delivery driver kept me updated on the morning of arrival and brought the car right to my driveway. He walked me through the paperwork, gave me time to look around it, and was gone within twenty minutes — effortless.”', '/assets/reviews/profiles-photos/james-whitfield.jpg', 'Kept updated on the morning of arrival|Car brought directly to the driveway|Delivery paperwork handled smoothly and quickly', '2026-11-27', 'published', 3),
  ('amara-okafor', 'Amara Okafor', 'Houston, Texas', 'Communication & support', 5, '“What stood out most was the communication. I had questions about the inspection notes and the paperwork, and I always got a clear written reply the same day. Friendly, patient and never pushy — exactly how car buying should feel.”', '/assets/reviews/profiles-photos/amara-okafor.jpg', 'Clear written replies the same day|Questions about inspection notes and paperwork handled patiently|Friendly and never pushy', '2026-12-09', 'published', 4),
  ('daniel-kowalski', 'Daniel Kowalski', 'Chicago, Illinois', 'Arrived in excellent condition', 5, '“After a long trip on the transporter I expected it to need a proper clean, but it arrived spotless and in excellent condition — inside and out, just as it left Texas. Even the small things, like the handbook and spare key, were exactly as described.”', '/assets/reviews/profiles-photos/daniel-kowalski.jpg', 'Arrived spotless, inside and out|Condition matched how the car left Texas|Handbook and spare key exactly as described', '2026-11-21', 'published', 5),
  ('emily-hart', 'Emily Hart', 'Denver, Colorado', 'Price & overall experience', 4, '“On price, DM Motor Group were sharper than two local dealers quoting for a similar car, and nothing was added at the last minute. The only reason for four stars is the paperwork took an extra day while a bank detail was confirmed — but they kept me informed throughout and I’d buy from them again.”', '/assets/reviews/profiles-photos/emily-hart.jpg', 'Price sharper than two local dealers for a similar car|Nothing added at the last minute|Paperwork took an extra day — with updates throughout', '2026-11-14', 'published', 6),
  ('lars-johansson', 'Lars Johansson', 'Gothenburg, Sweden', 'Professional service', 5, '“Buying from abroad felt just as professional as buying locally. The export paperwork, shipping updates and final documents were all handled clearly and on schedule, and the car left the US exactly as presented. A very capable team.”', '/assets/reviews/profiles-photos/lars-johansson.jpg', 'Export paperwork and final documents handled clearly|Shipping updates provided on schedule|Car left the US exactly as presented', '2026-11-30', 'published', 7),
  ('priya-nair', 'Priya Nair', 'Austin, Texas', 'Delivery timing', 4, '“My car arrived two days later than the first estimate — weather on the route, apparently — so I knocked a star off for that. To be fair, they answered my messages right away, kept me updated, and the car itself is lovely. Delighted with it overall, just plan a little buffer on timing.”', '/assets/reviews/profiles-photos/priya-nair.jpg', 'Arrived two days later than the first estimate|Messages answered right away while waiting|Delighted with the car overall — allow a little buffer on timing', '2026-12-06', 'published', 8),
  ('oliver-thompson', 'Oliver Thompson', 'Nashville, Tennessee', 'Matched the online listing', 5, '“I compared the listing photos and video against the car piece by piece when it arrived: same marks, same mileage, same spec, nothing missed. That honesty is rare when you’re buying sight-unseen, and it’s why I’d recommend them.”', '/assets/reviews/profiles-photos/oliver-thompson.jpg', 'Listing photos and video matched the car piece by piece|Same marks, mileage and spec as described|Would recommend DM Motor Group', '2026-11-25', 'published', 9),
  ('charlotte-dubois', 'Charlotte Dubois', 'Lyon, France', 'Buying & delivery experience', 5, '“From my first enquiry to the keys in my hand, everything ran smoothly — honest photos, clear pricing, careful delivery and a follow-up afterwards to check I was happy. It felt like buying from people who genuinely care about their customers.”', '/assets/reviews/profiles-photos/charlotte-dubois.jpg', 'Smooth from first enquiry to handover|Honest photos and clear pricing|Follow-up afterwards to confirm everything was happy', '2026-12-01', 'published', 10)
on conflict (slug) do nothing;
