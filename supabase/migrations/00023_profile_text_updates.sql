-- Wording updates for four customer profiles (delivery timing corrected to
-- 4 days for same-country USA delivery; website/dealer praise and bicycle
-- purchase added). Safe to run after 00017; idempotent by slug.
update public.customer_profiles set
  body = '“My car arrived four days later than the first estimate — weather on the route, apparently — so I knocked a star off for that. To be fair, they answered my messages right away, kept me updated, and the car itself is lovely. Delighted with it overall, just plan a little buffer on timing.”',
  highlights = 'Arrived four days later than the first estimate|Messages answered right away while waiting|Delighted with the car overall — allow a little buffer on timing'
where slug = 'priya-nair';

update public.customer_profiles set
  body = '“The website made it so easy to compare cars and prices, and DM Motor Group were sharper than two local dealers quoting for a similar car — nothing was added at the last minute. We even ordered a bicycle for my daughter through them and it arrived safely too. The only reason for four stars is the paperwork took an extra day while a bank detail was confirmed, but they kept me informed throughout and I’d buy from them again.”',
  highlights = 'Website made comparing cars and prices easy|Sharper price than two local dealers, nothing added at the last minute|Bicycle for my daughter arrived safely too|Paperwork took an extra day — with updates throughout'
where slug = 'emily-hart';

update public.customer_profiles set
  body = '“I was a bit nervous buying a car without visiting in person, but I love how this dealer explains everything so patiently. The whole process was straightforward — every document arrived in order, each step was explained before I paid anything, and there were no surprises at all from start to finish. I found them through the website and I’m so glad I did.”',
  highlights = 'Love how patiently this dealer explains everything|Every document arrived in order, each step explained before payment|No surprises from start to finish'
where slug = 'sofia-ramirez';

update public.customer_profiles set
  body = '“From my first enquiry to the keys in my hand, everything ran smoothly — honest photos, clear pricing, careful delivery and a follow-up afterwards to check I was happy. It felt like buying from people who genuinely care about their customers. Friends keep asking where I bought it, and when I’m ready for my next car, DM Motor Group will be my first call.”',
  highlights = 'Smooth from first enquiry to handover|Honest photos and clear pricing|Follow-up afterwards — and my first call for the next car'
where slug = 'charlotte-dubois';
