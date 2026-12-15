-- Wording updates for four customer profiles (delivery timing corrected to
-- 4 days for same-country USA delivery; website/dealer praise and bicycle
-- purchase added). Safe to run after 00017; idempotent by slug.
update public.customer_profiles set
  body = '“It arrived four days later than first estimated, so I knocked off one star. But they kept me updated, answered right away, and the car is lovely.”',
  highlights = 'Arrived four days later than the first estimate|Messages answered right away while waiting|Delighted with the car overall — allow a little buffer on timing'
where slug = 'priya-nair';

update public.customer_profiles set
  body = '“The website made comparing cars easy, and the price beat two local dealers with nothing added. We even ordered a bicycle for my daughter — it arrived safely too. Four stars only because paperwork took an extra day.”',
  highlights = 'Website made comparing cars and prices easy|Sharper price than two local dealers, nothing added at the last minute|Bicycle for my daughter arrived safely too|Paperwork took an extra day — with updates throughout'
where slug = 'emily-hart';

update public.customer_profiles set
  body = '“I was nervous buying without visiting, but I love how patiently this dealer explains everything. Every step was clear before I paid — no surprises at all.”',
  highlights = 'Love how patiently this dealer explains everything|Every document arrived in order, each step explained before payment|No surprises from start to finish'
where slug = 'sofia-ramirez';

update public.customer_profiles set
  body = '“Everything ran smoothly from first enquiry to the keys in my hand — honest photos, clear pricing and careful delivery. DM will be my first call for my next car.”',
  highlights = 'Smooth from first enquiry to handover|Honest photos and clear pricing|Follow-up afterwards — and my first call for the next car'
where slug = 'charlotte-dubois';
