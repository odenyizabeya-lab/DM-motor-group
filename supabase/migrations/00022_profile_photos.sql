-- Point the 10 published customer profiles at their downloaded real portrait photos.
-- Safe to run after 00017 (idempotent).
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/marcus-bennett.jpg' where slug = 'marcus-bennett';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/sofia-ramirez.jpg' where slug = 'sofia-ramirez';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/james-whitfield.jpg' where slug = 'james-whitfield';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/amara-okafor.jpg' where slug = 'amara-okafor';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/daniel-kowalski.jpg' where slug = 'daniel-kowalski';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/emily-hart.jpg' where slug = 'emily-hart';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/lars-johansson.jpg' where slug = 'lars-johansson';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/priya-nair.jpg' where slug = 'priya-nair';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/oliver-thompson.jpg' where slug = 'oliver-thompson';
update public.customer_profiles set photo_url = '/assets/reviews/profiles-photos/charlotte-dubois.jpg' where slug = 'charlotte-dubois';
