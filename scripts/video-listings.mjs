/* Curated map of the user's downloaded car videos → showroom listings.
 * Source files live in C:\Users\HP\Downloads and are never modified. */
const D = 'C:\\Users\\HP\\Downloads\\';
const F = {
  6: 'WhatsApp Video 2026-11-07 at 5.46.12 AM.mp4',
  7: 'WhatsApp Video 2026-11-07 at 5.50.12 AM.mp4',
  8: 'WhatsApp Video 2026-11-07 at 5.50.17 AM.mp4',
  9: 'WhatsApp Video 2026-11-07 at 5.50.21 AM.mp4',
  10: 'WhatsApp Video 2026-11-07 at 5.51.00 AM.mp4',
  11: 'WhatsApp Video 2026-11-07 at 5.51.15 AM.mp4',
  12: 'WhatsApp Video 2026-11-07 at 5.51.19 AM.mp4',
  13: 'WhatsApp Video 2026-11-07 at 5.51.21 AM (1).mp4',
  14: 'WhatsApp Video 2026-11-07 at 5.51.21 AM.mp4',
  15: 'WhatsApp Video 2026-11-07 at 5.51.22 AM.mp4',
  16: 'WhatsApp Video 2026-11-07 at 5.51.27 AM.mp4',
  17: 'WhatsApp Video 2026-11-07 at 5.51.39 AM.mp4',
  18: 'WhatsApp Video 2026-11-07 at 5.52.05 AM.mp4',
  19: 'WhatsApp Video 2026-11-07 at 5.52.07 AM (1).mp4',
  20: 'WhatsApp Video 2026-11-07 at 5.52.07 AM.mp4',
  21: 'WhatsApp Video 2026-11-07 at 5.52.08 AM.mp4',
  22: 'WhatsApp Video 2026-11-07 at 5.52.11 AM.mp4',
  23: 'WhatsApp Video 2026-11-07 at 5.52.13 AM.mp4',
  24: 'WhatsApp Video 2026-11-07 at 5.52.14 AM.mp4',
  25: 'WhatsApp Video 2026-11-07 at 5.52.15 AM.mp4',
  26: 'WhatsApp Video 2026-11-07 at 5.52.17 AM.mp4',
  27: 'WhatsApp Video 2026-11-07 at 5.52.18 AM.mp4',
  28: 'WhatsApp Video 2026-11-07 at 5.52.19 AM.mp4',
  29: 'WhatsApp Video 2026-11-07 at 5.53.20 AM.mp4',
  30: 'WhatsApp Video 2026-11-07 at 5.53.21 AM (1).mp4',
  31: 'WhatsApp Video 2026-11-07 at 5.53.21 AM (3).mp4',
  32: 'WhatsApp Video 2026-11-07 at 5.53.22 AM.mp4',
  33: 'WhatsApp Video 2026-11-07 at 5.53.26 AM.mp4',
  34: 'WhatsApp Video 2026-11-07 at 5.53.29 AM.mp4',
  36: 'WhatsApp Video 2026-11-07 at 5.53.29 AM (1).mp4',
  37: 'WhatsApp Video 2026-11-07 at 5.53.29 AM (2).mp4',
  38: 'WhatsApp Video 2026-11-07 at 5.53.30 AM (1).mp4',
  39: 'WhatsApp Video 2026-11-07 at 5.53.30 AM.mp4',
  40: 'WhatsApp Video 2026-11-07 at 5.53.31 AM.mp4',
  42: 'WhatsApp Video 2026-11-07 at 5.53.32 AM.mp4',
};
const L = (i, caption) => ({ file: D + F[i], caption });

const base = {
  currency: 'USD', status: 'published', inspectionStatus: 'none',
  location: '', mileage: null, vin: null, registration: null,
};

export const listings = [
  {
    ...base, slug: 'ferrari-sf90-stradale-2021', brand: 'Ferrari', model: 'SF90 Stradale', year: 2021,
    price: 0, category: 'sports', bodyType: 'Coupe', fuel: 'Hybrid', transmission: 'Dual-Clutch',
    engine: '4.0L twin-turbo V8 + 3 electric motors', exteriorColor: 'Rosso Corsa', interiorColor: 'Black',
    condition: 'Used', isFeatured: true,
    description: 'Ferrari SF90 Stradale captured inside a private supercar collection. Plug-in hybrid powertrain, all-wheel drive and sub-3-second acceleration with full carbon-fibre aero.',
    features: ['Plug-in hybrid V8', 'All-wheel drive', 'Carbon-fibre aero package', 'Racing seats', 'Front lifting system'],
    safetyFeatures: ['ABS with EBD', 'Traction control', 'Stability control'],
    videos: [L(8, 'Ferrari SF90 Stradale — showroom walk-around')],
  },
  {
    ...base, slug: 'ford-mustang-gt-2019', brand: 'Ford', model: 'Mustang GT', year: 2019,
    price: 0, category: 'sports', bodyType: 'Coupe', fuel: 'Petrol', transmission: 'Manual',
    engine: '5.0L Coyote V8', exteriorColor: 'Black', interiorColor: 'Black',
    condition: 'Used', isFeatured: false,
    description: 'Black Ford Mustang GT with the 5.0L V8, filmed at night with signature triple-bar tail lights. A modern American performance icon.',
    features: ['5.0L V8', 'Performance package', 'Sport seats', 'Launch control'],
    safetyFeatures: ['Rear camera', 'Stability control', 'Traction control'],
    videos: [L(32, 'Ford Mustang GT — night rear and exterior')],
  },
  {
    ...base, slug: 'bugatti-chiron-super-sport-2020', brand: 'Bugatti', model: 'Chiron Super Sport', year: 2020,
    price: 0, category: 'sports', bodyType: 'Coupe', fuel: 'Petrol', transmission: 'Automatic',
    engine: '8.0L quad-turbo W16', exteriorColor: 'Blue / Orange carbon', interiorColor: 'Black',
    condition: 'Used', isFeatured: true,
    description: 'Bugatti Chiron Super Sport in exposed blue and orange carbon, surrounded by other hypercars in a private showroom. A true collector piece.',
    features: ['8.0L quad-turbo W16', 'Carbon-fibre body', 'All-wheel drive', 'Top-speed package'],
    safetyFeatures: ['ABS', 'Traction control', 'Stability control'],
    videos: [L(33, 'Bugatti Chiron Super Sport — supercar showroom walk-around')],
  },
];
