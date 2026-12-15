-- DM Motor Group: run ALL of this in Supabase SQL Editor (one paste, one Run).
-- ============================================================
-- STEP 1 of 6: testimonial avatar column
-- ============================================================
-- Optional profile-picture URL for customer reviews submitted from the website.
-- The review system works without this column (initials avatars are used);
-- run this in the Supabase SQL editor to enable customer photo URLs.
alter table public.testimonials
  add column if not exists avatar_url text not null default '';

-- ============================================================
-- STEP 2 of 6: customer profiles table + existing profiles
-- ============================================================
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

-- ============================================================
-- STEP 3 of 6: verified purchase flag
-- ============================================================
-- Admin-controlled "Verified Purchase" flag for customer profiles.
-- Safe to run whether or not 00017 already included the column.
alter table public.customer_profiles
  add column if not exists verified boolean not null default false;

-- ============================================================
-- STEP 4 of 6: vehicle-linked testimonials + topics
-- ============================================================
-- Link submitted testimonials to the exact vehicle they were written for,
-- and support a review topic. Reviews never mix between vehicles:
-- the website filters vehicle pages by vehicle_slug (or legacy vehicle_label).
alter table public.testimonials
  add column if not exists vehicle_slug text not null default '',
  add column if not exists topic text not null default '';
create index if not exists idx_testimonials_vehicle_slug on public.testimonials (vehicle_slug);

-- ============================================================
-- STEP 5 of 6: profile templates table columns + 150 templates
-- ============================================================
-- Reusable customer profile templates (150): one per row, 5 per country for 30 countries.
-- Templates are NOT customer reviews: they carry no review text or rating experience.
-- Admin turns a template into a published profile (Admin -> Customer Profiles -> Use as profile)
-- only with genuine customer content. Public review sections only use kind='profile' rows.
alter table public.customer_profiles
  add column if not exists kind text not null default 'profile' check (kind in ('profile', 'template')),
  add column if not exists country_code text not null default '';
insert into public.customer_profiles (slug, name, location, country_code, kind, body, photo_url, status)
select slug, name, location, country_code, 'template', '', '/assets/reviews/templates-photos/' || slug || '.jpg', 'draft'
from (values
('amelia-smith-gb','Amelia Smith','London, United Kingdom','GB'),
('george-brown-gb','George Brown','Manchester, United Kingdom','GB'),
('olivia-johnson-gb','Olivia Johnson','Edinburgh, United Kingdom','GB'),
('harry-walker-gb','Harry Walker','London, United Kingdom','GB'),
('isla-taylor-gb','Isla Taylor','Manchester, United Kingdom','GB'),
('liam-johnson-ca','Liam Johnson','Toronto, Canada','CA'),
('emma-jones-ca','Emma Jones','Vancouver, Canada','CA'),
('noah-davis-ca','Noah Davis','Montreal, Canada','CA'),
('olivia-smith-ca','Olivia Smith','Toronto, Canada','CA'),
('ethan-brown-ca','Ethan Brown','Vancouver, Canada','CA'),
('mia-schneider-de','Mia Schneider','Berlin, Germany','DE'),
('leon-meyer-de','Leon Meyer','Munich, Germany','DE'),
('emma-hoffmann-de','Emma Hoffmann','Hamburg, Germany','DE'),
('finn-schmidt-de','Finn Schmidt','Berlin, Germany','DE'),
('anna-weber-de','Anna Weber','Munich, Germany','DE'),
('louis-thomas-fr','Louis Thomas','Paris, France','FR'),
('emma-petit-fr','Emma Petit','Lyon, France','FR'),
('gabriel-moreau-fr','Gabriel Moreau','Marseille, France','FR'),
('jade-dubois-fr','Jade Dubois','Paris, France','FR'),
('raphael-richard-fr','Raphael Richard','Lyon, France','FR'),
('charlotte-taylor-au','Charlotte Taylor','Sydney, Australia','AU'),
('oliver-thompson-au','Oliver Thompson','Melbourne, Australia','AU'),
('amelia-jones-au','Amelia Jones','Brisbane, Australia','AU'),
('leo-brown-au','Leo Brown','Sydney, Australia','AU'),
('isla-davis-au','Isla Davis','Melbourne, Australia','AU'),
('levi-fischer-ch','Levi Fischer','Zurich, Switzerland','CH'),
('mia-baumann-ch','Mia Baumann','Geneva, Switzerland','CH'),
('noel-meier-ch','Noel Meier','Bern, Switzerland','CH'),
('emma-widmer-ch','Emma Widmer','Zurich, Switzerland','CH'),
('luis-schulz-ch','Luis Schulz','Geneva, Switzerland','CH'),
('emma-smit-nl','Emma Smit','Amsterdam, Netherlands','NL'),
('lucas-mulder-nl','Lucas Mulder','Rotterdam, Netherlands','NL'),
('julie-van-den-berg-nl','Julie Van den Berg','Utrecht, Netherlands','NL'),
('sem-visser-nl','Sem Visser','Amsterdam, Netherlands','NL'),
('mila-de-boer-nl','Mila De Boer','Rotterdam, Netherlands','NL'),
('noah-kristiansen-no','Noah Kristiansen','Oslo, Norway','NO'),
('emma-hansen-no','Emma Hansen','Bergen, Norway','NO'),
('jakob-larsen-no','Jakob Larsen','Trondheim, Norway','NO'),
('olivia-pedersen-no','Olivia Pedersen','Oslo, Norway','NO'),
('emil-karlsen-no','Emil Karlsen','Bergen, Norway','NO'),
('alice-svensson-se','Alice Svensson','Stockholm, Sweden','SE'),
('leo-johansson-se','Leo Johansson','Gothenburg, Sweden','SE'),
('wilma-eriksson-se','Wilma Eriksson','Malmo, Sweden','SE'),
('oscar-persson-se','Oscar Persson','Stockholm, Sweden','SE'),
('ella-andersson-se','Ella Andersson','Gothenburg, Sweden','SE'),
('william-jorgensen-dk','William Jorgensen','Copenhagen, Denmark','DK'),
('alma-hansen-dk','Alma Hansen','Aarhus, Denmark','DK'),
('oscar-christensen-dk','Oscar Christensen','Odense, Denmark','DK'),
('clara-rasmussen-dk','Clara Rasmussen','Copenhagen, Denmark','DK'),
('elias-nielsen-dk','Elias Nielsen','Aarhus, Denmark','DK'),
('emma-peeters-be','Emma Peeters','Brussels, Belgium','BE'),
('lucas-jacobs-be','Lucas Jacobs','Antwerp, Belgium','BE'),
('olivia-claes-be','Olivia Claes','Ghent, Belgium','BE'),
('louis-dekker-be','Louis Dekker','Brussels, Belgium','BE'),
('mia-maes-be','Mia Maes','Antwerp, Belgium','BE'),
('paul-huber-at','Paul Huber','Vienna, Austria','AT'),
('mia-mueller-at','Mia Mueller','Graz, Austria','AT'),
('finn-hofer-at','Finn Hofer','Salzburg, Austria','AT'),
('emma-gruber-at','Emma Gruber','Vienna, Austria','AT'),
('leon-wagner-at','Leon Wagner','Graz, Austria','AT'),
('emma-sullivan-ie','Emma Sullivan','Dublin, Ireland','IE'),
('jack-o-brien-ie','Jack O''Brien','Cork, Ireland','IE'),
('olivia-connor-ie','Olivia Connor','Galway, Ireland','IE'),
('noah-kelly-ie','Noah Kelly','Dublin, Ireland','IE'),
('saoirse-smith-ie','Saoirse Smith','Cork, Ireland','IE'),
('oliver-williams-nz','Oliver Williams','Auckland, New Zealand','NZ'),
('charlotte-ngata-nz','Charlotte Ngata','Wellington, New Zealand','NZ'),
('noah-evans-nz','Noah Evans','Christchurch, New Zealand','NZ'),
('isla-thompson-nz','Isla Thompson','Auckland, New Zealand','NZ'),
('leo-taylor-nz','Leo Taylor','Wellington, New Zealand','NZ'),
('emma-schneider-lu','Emma Schneider','Luxembourg City, Luxembourg','LU'),
('leo-becker-lu','Leo Becker','Esch-sur-Alzette, Luxembourg','LU'),
('olivia-muller-lu','Olivia Muller','Differdange, Luxembourg','LU'),
('lucas-fischer-lu','Lucas Fischer','Luxembourg City, Luxembourg','LU'),
('mia-wagner-lu','Mia Wagner','Esch-sur-Alzette, Luxembourg','LU'),
('elias-koskinen-fi','Elias Koskinen','Helsinki, Finland','FI'),
('aino-lehtinen-fi','Aino Lehtinen','Espoo, Finland','FI'),
('leo-virtanen-fi','Leo Virtanen','Tampere, Finland','FI'),
('emma-hamalainen-fi','Emma Hamalainen','Helsinki, Finland','FI'),
('oliver-lehtonen-fi','Oliver Lehtonen','Espoo, Finland','FI'),
('emma-karlsson-is','Emma Karlsson','Reykjavik, Iceland','IS'),
('jon-stefansdottir-is','Jon Stefansdottir','Kopavogur, Iceland','IS'),
('anna-jonsson-is','Anna Jonsson','Hafnarfjordur, Iceland','IS'),
('sigurdur-gudmundsdottir-is','Sigurdur Gudmundsdottir','Reykjavik, Iceland','IS'),
('asta-halldorsson-is','Asta Halldorsson','Kopavogur, Iceland','IS'),
('lucas-koh-sg','Lucas Koh','Singapore, Singapore','SG'),
('emma-tan-sg','Emma Tan','Singapore, Singapore','SG'),
('ethan-ng-sg','Ethan Ng','Singapore, Singapore','SG'),
('olivia-chan-sg','Olivia Chan','Singapore, Singapore','SG'),
('noah-ang-sg','Noah Ang','Singapore, Singapore','SG'),
('hina-kobayashi-jp','Hina Kobayashi','Tokyo, Japan','JP'),
('haruto-suzuki-jp','Haruto Suzuki','Osaka, Japan','JP'),
('yui-watanabe-jp','Yui Watanabe','Kyoto, Japan','JP'),
('sora-nakamura-jp','Sora Nakamura','Tokyo, Japan','JP'),
('aoi-sato-jp','Aoi Sato','Osaka, Japan','JP'),
('ji-woo-han-kr','Ji-woo Han','Seoul, South Korea','KR'),
('seo-yeon-park-kr','Seo-yeon Park','Busan, South Korea','KR'),
('do-yun-kang-kr','Do-yun Kang','Incheon, South Korea','KR'),
('ha-rin-lim-kr','Ha-rin Lim','Seoul, South Korea','KR'),
('min-jun-lee-kr','Min-jun Lee','Busan, South Korea','KR'),
('fatima-al-mansoori-ae','Fatima Al Mansoori','Abu Dhabi, United Arab Emirates','AE'),
('ahmed-al-hashemi-ae','Ahmed Al Hashemi','Abu Dhabi, United Arab Emirates','AE'),
('maryam-al-ameri-ae','Maryam Al Ameri','Sharjah, United Arab Emirates','AE'),
('khalid-al-ketbi-ae','Khalid Al Ketbi','Sharjah, United Arab Emirates','AE'),
('latifa-al-suwaidi-ae','Latifa Al Suwaidi','Abu Dhabi, United Arab Emirates','AE'),
('mohammed-al-ansari-qa','Mohammed Al Ansari','Doha, Qatar','QA'),
('aisha-al-hitmi-qa','Aisha Al Hitmi','Al Rayyan, Qatar','QA'),
('khalid-al-marri-qa','Khalid Al Marri','Lusail, Qatar','QA'),
('mariam-al-thani-qa','Mariam Al Thani','Doha, Qatar','QA'),
('hamad-al-sulaiti-qa','Hamad Al Sulaiti','Al Rayyan, Qatar','QA'),
('noura-al-qahtani-sa','Noura Al-Qahtani','Riyadh, Saudi Arabia','SA'),
('mohammed-al-ghamdi-sa','Mohammed Al-Ghamdi','Jeddah, Saudi Arabia','SA'),
('sarah-alshammari-sa','Sarah Alshammari','Khobar, Saudi Arabia','SA'),
('fahad-al-harbi-sa','Fahad Al-Harbi','Riyadh, Saudi Arabia','SA'),
('reem-al-dossari-sa','Reem Al-Dossari','Jeddah, Saudi Arabia','SA'),
('abdullah-al-rashidi-kw','Abdullah Al-Rashidi','Kuwait City, Kuwait','KW'),
('maryam-al-dosari-kw','Maryam Al-Dosari','Salmiya, Kuwait','KW'),
('fahad-al-ghanim-kw','Fahad Al-Ghanim','Hawalli, Kuwait','KW'),
('fatima-al-ajmi-kw','Fatima Al-Ajmi','Kuwait City, Kuwait','KW'),
('khalid-al-harbi-kw','Khalid Al-Harbi','Salmiya, Kuwait','KW'),
('emma-carlesi-mc','Emma Carlesi','Monaco, Monaco','MC'),
('lucas-faccioli-mc','Lucas Faccioli','Monte Carlo, Monaco','MC'),
('olivia-ragnola-mc','Olivia Ragnola','Fontvieille, Monaco','MC'),
('hugo-boeri-mc','Hugo Boeri','Monaco, Monaco','MC'),
('mia-estienne-mc','Mia Estienne','Monte Carlo, Monaco','MC'),
('noah-marxer-li','Noah Marxer','Vaduz, Liechtenstein','LI'),
('emma-hoop-li','Emma Hoop','Schaan, Liechtenstein','LI'),
('luis-kindle-li','Luis Kindle','Balzers, Liechtenstein','LI'),
('olivia-wachter-li','Olivia Wachter','Vaduz, Liechtenstein','LI'),
('levi-frommelt-li','Levi Frommelt','Schaan, Liechtenstein','LI'),
('sofia-conti-it','Sofia Conti','Rome, Italy','IT'),
('leonardo-gallo-it','Leonardo Gallo','Milan, Italy','IT'),
('aurora-ferrari-it','Aurora Ferrari','Naples, Italy','IT'),
('tommaso-moretti-it','Tommaso Moretti','Rome, Italy','IT'),
('ginevra-bruno-it','Ginevra Bruno','Milan, Italy','IT'),
('martin-perez-es','Martin Perez','Madrid, Spain','ES'),
('lucia-garcia-es','Lucia Garcia','Barcelona, Spain','ES'),
('lucas-fernandez-es','Lucas Fernandez','Valencia, Spain','ES'),
('sofia-sanchez-es','Sofia Sanchez','Madrid, Spain','ES'),
('diego-martin-es','Diego Martin','Barcelona, Spain','ES'),
('maria-jesus-pt','Maria Jesus','Lisbon, Portugal','PT'),
('joao-santos-pt','Joao Santos','Porto, Portugal','PT'),
('leonor-oliveira-pt','Leonor Oliveira','Braga, Portugal','PT'),
('miguel-martins-pt','Miguel Martins','Lisbon, Portugal','PT'),
('beatriz-silva-pt','Beatriz Silva','Porto, Portugal','PT'),
('david-shapira-il','David Shapira','Tel Aviv, Israel','IL'),
('noa-mizrahi-il','Noa Mizrahi','Jerusalem, Israel','IL'),
('noam-dahan-il','Noam Dahan','Haifa, Israel','IL'),
('maya-azulay-il','Maya Azulay','Tel Aviv, Israel','IL'),
('uri-levi-il','Uri Levi','Jerusalem, Israel','IL')
) as v(slug, name, location, country_code)
on conflict (slug) do nothing;

-- Step 6 (template photos) is already included above: photo_url values
-- already point to /assets/reviews/templates-photos/<slug>.jpg
