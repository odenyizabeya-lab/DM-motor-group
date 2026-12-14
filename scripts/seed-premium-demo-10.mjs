/* Seed the 10 premium DEMONSTRATION listings (Mercedes-Benz, BMW, Land
 * Rover, Porsche, Audi, Lexus, Cadillac, Ford, Chevrolet, Bentley).
 *
 * Honesty rules baked in:
 *  - Every row is a demonstration example built from published manufacturer
 *    specifications for that model year/trim. It is NOT a specific vehicle
 *    in stock.
 *  - VIN, chassis number, engine number, mileage and registration year are
 *    NEVER invented: they stay empty and are omitted on the website until a
 *    genuine vehicle is supplied and its documents are entered in Admin.
 *  - spec.isDemo = 'true' labels the listing on the website and makes the
 *    server refuse every online purchase for it.
 *  - The attached video is embedded reference presentation footage of the
 *    same model, captioned as such. Replace it with a real walkaround of
 *    the actual car when one is supplied.
 *  - Prices are illustrative demonstration figures based on the model's
 *    US market/MSRP level for that year.
 *
 * Idempotent: re-running updates the same slugs and never duplicates.
 * Usage: node scripts/seed-premium-demo-10.mjs [--dry-run]
 */
import fs from 'node:fs';

const env = {};
for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim();
}
const H = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'Content-Type': 'application/json' };
const BASE = env.SUPABASE_URL + '/rest/v1/';
const DRY = process.argv.includes('--dry-run');

const DEMO_NOTE = 'Demonstration listing: this page presents the manufacturer specification for this model as a showroom example. It is not a specific vehicle in stock, and the price shown is illustrative. When a genuine vehicle is supplied, its verified VIN, mileage, registration and documents will be recorded here in place of this example.';

const V = [
  {
    slug: 'mercedes-benz-s-580-4matic-2024-demo', brand: 'Mercedes-Benz', model: 'S 580 4MATIC', year: 2024,
    trim: 'Sedan', category: 'luxury', is_featured: true, body_type: 'Sedan',
    engine: '4.0 L V8 biturbo petrol', transmission: '9-speed automatic (9G-TRONIC)', fuel: 'Petrol',
    exterior_color: 'Obsidian Black metallic (example)', interior_color: 'Macchiato Beige Nappa leather (example)',
    price: 124500, market: 124500, youtube: 'miMr5UqZxiE',
    spec: {
      engineCapacity: '3,996 cc', engineType: 'V8 biturbo, mild-hybrid', horsepower: '496 hp',
      drivetrain: 'All-wheel drive (4MATIC)', doors: '4', seats: '5',
      airConditioning: 'THERMATIC dual-zone automatic climate control',
      navigation: 'MBUX navigation with augmented-reality head-up display (model equipment)',
      reverseCamera: '360-degree camera (model equipment)', parkingSensors: 'Active Parking Assist with PARKTRONIC',
      sunroof: 'Panoramic sliding sunroof (model equipment)', alloyWheels: 'Model-specific alloy wheels (example)',
      countryOfOrigin: 'Germany',
    },
    features: ['MBUX interior assistant', 'Burmester surround sound (model equipment)', '64-colour ambient lighting', 'Adaptive air suspension', 'Power soft-close doors', 'Executive rear seats (model equipment)'],
    safety: ['Active Brake Assist', 'Blind Spot Assist', 'Active Lane Keeping Assist', 'DISTRONIC adaptive cruise control'],
    desc: 'The flagship Mercedes-Benz S-Class with the 496 hp biturbo V8 and 4MATIC all-wheel drive, presented as a demonstration example of the model\'s manufacturer specification.',
  },
  {
    slug: 'bmw-x7-xdrive40i-2024-demo', brand: 'BMW', model: 'X7', year: 2024,
    trim: 'xDrive40i', category: 'suv', is_featured: true, body_type: 'SUV',
    engine: '3.0 L inline-6 mild-hybrid petrol', transmission: '8-speed automatic', fuel: 'Petrol',
    exterior_color: 'Brooklyn Grey metallic (example)', interior_color: 'Black leather (example)',
    price: 77850, market: 77850, youtube: 'wChdOcHV8xA',
    spec: {
      engineCapacity: '2,998 cc', engineType: 'Inline-6 turbo mild-hybrid', horsepower: '375 hp',
      drivetrain: 'All-wheel drive (xDrive)', doors: '4', seats: '6–7 (configuration dependent)',
      airConditioning: '4-zone automatic climate control',
      navigation: 'BMW Live Cockpit Professional navigation',
      reverseCamera: '360-degree Surround View camera (model equipment)', parkingSensors: 'Parking Assistant',
      sunroof: 'Panoramic Sky Lounge roof (model equipment)', alloyWheels: 'Model-specific alloy wheels (example)',
      countryOfOrigin: 'United States',
    },
    features: ['BMW Curved Display', 'Harman Kardon surround sound (model equipment)', 'Adaptive 2-axle air suspension', 'Panoramic Sky Lounge roof', 'Power tailgate', 'Third-row seating (model configuration)'],
    safety: ['Driving Assistant', 'Parking Assistant', 'Blind-spot monitoring', 'Tyre pressure monitoring'],
    desc: 'BMW\'s flagship seven-seat luxury SUV with the mild-hybrid inline-six, presented as a demonstration example of the 2024 xDrive40i manufacturer specification.',
  },
  {
    slug: 'land-rover-range-rover-autobiography-lwb-2024-demo', brand: 'Land Rover', model: 'Range Rover', year: 2024,
    trim: 'Autobiography LWB P530', category: 'luxury', is_featured: true, body_type: 'SUV',
    engine: '4.4 L twin-turbo V8 petrol', transmission: '8-speed automatic', fuel: 'Petrol',
    exterior_color: 'Santorini Black (example)', interior_color: 'Perlino semi-aniline leather (example)',
    price: 167750, market: 167750, youtube: 'PyQ7pRF7I4g',
    spec: {
      engineCapacity: '4,395 cc', engineType: 'Twin-turbo V8', horsepower: '523 hp',
      drivetrain: 'All-wheel drive', doors: '4', seats: '5',
      airConditioning: '4-zone climate control',
      navigation: 'Pivi Pro navigation (model equipment)',
      reverseCamera: '3D Surround Camera (model equipment)', parkingSensors: 'Front and rear parking aid',
      sunroof: 'Panoramic roof (model equipment)', alloyWheels: 'Model-specific alloy wheels (example)',
      countryOfOrigin: 'United Kingdom',
    },
    features: ['Executive Class rear seating (LWB model equipment)', 'Meridian Signature audio (model equipment)', 'Electronic air suspension', 'Soft door close', 'Hot stone massage seats (model equipment)', 'Power deployable side steps (model equipment)'],
    safety: ['Adaptive cruise control with steering assist', 'Blind spot assist', 'Clear Exit Monitor', '360-degree parking aid'],
    desc: 'The long-wheelbase Range Rover Autobiography with the 523 hp twin-turbo V8, presented as a demonstration example of the 2024 P530 manufacturer specification.',
  },
  {
    slug: 'porsche-911-carrera-s-2024-demo', brand: 'Porsche', model: '911', year: 2024,
    trim: 'Carrera S', category: 'sports', is_featured: true, body_type: 'Coupe',
    engine: '3.0 L twin-turbo flat-6 petrol', transmission: '8-speed dual-clutch automatic (PDK)', fuel: 'Petrol',
    exterior_color: 'Guards Red (example)', interior_color: 'Black leather (example)',
    price: 131300, market: 131300, youtube: 'SjrarcM7HoY',
    spec: {
      engineCapacity: '2,981 cc', engineType: 'Twin-turbo flat-6 (boxer)', horsepower: '443 hp',
      drivetrain: 'Rear-wheel drive', doors: '2', seats: '4 (2+2)',
      airConditioning: 'Dual-zone automatic climate control',
      navigation: 'Porsche Communication Management (PCM) navigation (model equipment)',
      reverseCamera: 'Reversing camera (model equipment)', parkingSensors: 'Front and rear ParkAssist (model equipment)',
      sunroof: 'Glass sunroof (model equipment)', alloyWheels: 'Carrera S model-specific alloy wheels (example)',
      countryOfOrigin: 'Germany',
    },
    features: ['Sport Chrono package (model equipment)', 'PASM sport suspension (model equipment)', 'BOSE surround sound (model equipment)', 'Sports exhaust system (model equipment)', 'Launch control (PDK)', 'Rear-axle steering (model equipment)'],
    safety: ['Porsche Stability Management (PSM)', 'Adaptive cruise control (model equipment)', 'Lane keeping assist (model equipment)', 'Tyre pressure monitoring'],
    desc: 'The eighth-generation 911 Carrera S (992) with the 443 hp twin-turbo flat-six and PDK gearbox, presented as a demonstration example of the 2024 manufacturer specification.',
  },
  {
    slug: 'audi-rs-6-avant-performance-2024-demo', brand: 'Audi', model: 'RS 6 Avant', year: 2024,
    trim: 'Performance', category: 'luxury', is_featured: false, body_type: 'Wagon',
    engine: '4.0 L twin-turbo V8 petrol', transmission: '8-speed automatic (Tiptronic)', fuel: 'Petrol',
    exterior_color: 'Nardo Gray (example)', interior_color: 'Cognac leather (example)',
    price: 126600, market: 126600, youtube: 'XnRnycTYPGc',
    spec: {
      engineCapacity: '3,996 cc', engineType: 'Twin-turbo V8 TFSI (Performance)', horsepower: '621 hp',
      drivetrain: 'All-wheel drive (quattro)', doors: '4', seats: '5',
      airConditioning: '4-zone automatic climate control',
      navigation: 'MMI navigation plus (model equipment)',
      reverseCamera: 'Surround-view camera (model equipment)', parkingSensors: 'Front and rear acoustic parking system',
      sunroof: 'Panoramic sunroof (model equipment)', alloyWheels: 'RS-specific forged alloy wheels (model equipment)',
      countryOfOrigin: 'Germany',
    },
    features: ['Adaptive air suspension with RS specific tuning', 'Bang & Olufsen 3D sound system (model equipment)', 'RS sport exhaust system (model equipment)', 'Matrix LED headlights', 'Power tailgate', 'Virtual cockpit plus'],
    safety: ['Adaptive cruise assist', 'Lane departure warning with corrective steering', 'Pre sense front', 'Blind spot monitoring (model equipment)'],
    desc: 'Audi\'s 621 hp RS 6 Avant Performance super-wagon, presented as a demonstration example of the 2024 manufacturer specification.',
  },
  {
    slug: 'lexus-lx-600-f-sport-2024-demo', brand: 'Lexus', model: 'LX 600', year: 2024,
    trim: 'F Sport', category: 'suv', is_featured: false, body_type: 'SUV',
    engine: '3.4 L twin-turbo V6 petrol', transmission: '10-speed automatic', fuel: 'Petrol',
    exterior_color: 'Atomic Silver (example)', interior_color: 'Black leather (example)',
    price: 102850, market: 102850, youtube: 'eBjCpB6fZ1g',
    spec: {
      engineCapacity: '3,445 cc', engineType: 'Twin-turbo V6', horsepower: '409 hp',
      drivetrain: 'Four-wheel drive', doors: '4', seats: '5',
      airConditioning: '4-zone automatic climate control',
      navigation: 'Lexus Interface navigation (model equipment)',
      reverseCamera: 'Panoramic View Monitor (model equipment)', parkingSensors: 'Intuitive Parking Assist',
      sunroof: 'Panoramic moonroof (model equipment)', alloyWheels: 'F Sport model-specific alloy wheels (example)',
      countryOfOrigin: 'Japan',
    },
    features: ['Mark Levinson 25-speaker audio (model equipment)', '12.3-inch touchscreen', 'Adaptive Variable Suspension (model equipment)', 'F Sport exterior styling', 'Heated and ventilated front seats', 'Power tailgate'],
    safety: ['Lexus Safety System+ 2.5', 'Blind Spot Monitor', 'Pre-Collision System', 'Lane Tracing Assist'],
    desc: 'The full-size Lexus LX 600 F Sport with the 409 hp twin-turbo V6 and 10-speed automatic, presented as a demonstration example of the 2024 manufacturer specification.',
  },
  {
    slug: 'cadillac-escalade-v-esv-2024-demo', brand: 'Cadillac', model: 'Escalade', year: 2024,
    trim: 'V-Series ESV', category: 'suv', is_featured: false, body_type: 'SUV',
    engine: '6.2 L supercharged V8 petrol', transmission: '10-speed automatic', fuel: 'Petrol',
    exterior_color: 'Black Raven (example)', interior_color: 'Jet Black leather (example)',
    price: 165000, market: 165000, youtube: 'KNVL7ydF9Tg',
    spec: {
      engineCapacity: '6,162 cc', engineType: 'Supercharged V8 (V-Series)', horsepower: '682 hp',
      drivetrain: 'Four-wheel drive', doors: '4', seats: '7–8 (configuration dependent)',
      airConditioning: 'Tri-zone automatic climate control',
      navigation: 'Curved OLED infotainment with embedded navigation (model equipment)',
      reverseCamera: 'HD Surround Vision (model equipment)', parkingSensors: 'Front and rear park assist',
      sunroof: 'Panoramic sunroof (model equipment)', alloyWheels: 'V-Series model-specific alloy wheels (example)',
      countryOfOrigin: 'United States',
    },
    features: ['Curved OLED dashboard displays', 'AKG Studio Reference audio (model equipment)', 'Magnetic Ride Control with air suspension', 'Super Cruise hands-free driving (model equipment)', 'Illuminated ambient lighting', 'Power running boards (model equipment)'],
    safety: ['Automatic Emergency Braking', 'Forward Collision Alert', 'Safety Alert Seat', 'HD Surround Vision'],
    desc: 'The 682 hp supercharged Escalade V (extended ESV form shown in the reference video), presented as a demonstration example of the 2024 manufacturer specification.',
  },
  {
    slug: 'ford-mustang-gt-premium-2024-demo', brand: 'Ford', model: 'Mustang', year: 2024,
    trim: 'GT Premium Fastback', category: 'sports', is_featured: false, body_type: 'Coupe',
    engine: '5.0 L V8 petrol', transmission: '10-speed automatic', fuel: 'Petrol',
    exterior_color: 'Grabber Blue (example)', interior_color: 'Black leather-trimmed (example)',
    price: 48000, market: 48000, youtube: 'n9hx-_dKTns',
    spec: {
      engineCapacity: '5,038 cc', engineType: 'Coyote V8 (Gen 4)', horsepower: '486 hp (with active exhaust, premium fuel)',
      drivetrain: 'Rear-wheel drive', doors: '2', seats: '4',
      airConditioning: 'Dual-zone electronic automatic climate control',
      navigation: 'SYNC 4 navigation (model equipment)',
      reverseCamera: 'Rear-view camera', parkingSensors: 'Rear parking sensors (model equipment)',
      sunroof: 'Not fitted to fastback (example trim)', alloyWheels: 'GT Premium model-specific alloy wheels (example)',
      countryOfOrigin: 'United States',
    },
    features: ['13.2-inch centre display', '12.4-inch digital instrument cluster', 'Active valve performance exhaust (model equipment)', 'MagneRide adaptive dampers (model equipment)', 'Bang & Olufsen sound (model equipment)', 'Launch control (automatic model equipment)'],
    safety: ['Pre-Collision Assist with Automatic Emergency Braking', 'Blind Spot Information System (model equipment)', 'Lane-Keeping System', 'Adaptive cruise control (model equipment)'],
    desc: 'The S650-generation Mustang GT Premium with the 486 hp 5.0-litre Coyote V8, presented as a demonstration example of the 2024 manufacturer specification.',
  },
  {
    slug: 'chevrolet-corvette-stingray-2lt-2024-demo', brand: 'Chevrolet', model: 'Corvette Stingray', year: 2024,
    trim: '2LT Coupe', category: 'sports', is_featured: true, body_type: 'Coupe',
    engine: '6.2 L naturally aspirated V8 petrol', transmission: '8-speed dual-clutch automatic', fuel: 'Petrol',
    exterior_color: 'Torch Red (example)', interior_color: 'Jet Black leather (example)',
    price: 72895, market: 72895, youtube: 'ODWnBhNN53s',
    spec: {
      engineCapacity: '6,162 cc', engineType: 'LT2 V8, mid-engine', horsepower: '495 hp',
      drivetrain: 'Rear-wheel drive', doors: '2', seats: '2',
      airConditioning: 'Dual-zone automatic climate control',
      navigation: 'Built-in navigation (model equipment)',
      reverseCamera: 'Rear vision camera', parkingSensors: 'Front and rear park assist (model equipment)',
      sunroof: 'Removable body-colour roof panel (coupe model equipment)', alloyWheels: 'Model-specific alloy wheels (example)',
      countryOfOrigin: 'United States',
    },
    features: ['Bose Performance Series audio (model equipment)', 'GT2 bucket seats (2LT model equipment)', 'Head-Up Display (2LT model equipment)', 'Performance Data Recorder (model equipment)', 'Heated and ventilated seats (2LT model equipment)', 'Front lift with GPS memory (model equipment)'],
    safety: ['Rear Cross Traffic Alert (model equipment)', 'Side Blind Zone Alert (model equipment)', 'StabiliTrak stability control', 'Four-wheel disc brakes with Brembo calipers (model equipment)'],
    desc: 'The mid-engine C8 Corvette Stingray 2LT with the 495 hp LT2 V8 and 8-speed dual-clutch gearbox, presented as a demonstration example of the 2024 manufacturer specification.',
  },
  {
    slug: 'bentley-bentayga-ewb-azure-2024-demo', brand: 'Bentley', model: 'Bentayga EWB', year: 2024,
    trim: 'Azure', category: 'luxury', is_featured: true, body_type: 'SUV',
    engine: '4.0 L twin-turbo V8 petrol', transmission: '8-speed automatic', fuel: 'Petrol',
    exterior_color: 'British Racing Green (example)', interior_color: 'Newmarket Tan leather (example)',
    price: 274550, market: 274550, youtube: 'UB7qZcMBU7Y',
    spec: {
      engineCapacity: '3,996 cc', engineType: 'Twin-turbo V8', horsepower: '524 hp',
      drivetrain: 'All-wheel drive', doors: '4', seats: '4–5 (configuration dependent)',
      airConditioning: '4-zone automatic climate control',
      navigation: 'Bentley infotainment with navigation (model equipment)',
      reverseCamera: 'Surround-view camera system (model equipment)', parkingSensors: 'Front and rear parking sensors',
      sunroof: 'Panoramic sunroof (model equipment)', alloyWheels: 'Model-specific alloy wheels (example)',
      countryOfOrigin: 'United Kingdom',
    },
    features: ['Extended wheelbase rear cabin', 'Airline Seat Specification (model equipment)', 'Naim for Bentley audio (model equipment)', 'Diamond quilting (model equipment)', 'Rear entertainment screens (model equipment)', 'Electronic air suspension'],
    safety: ['Adaptive cruise control', 'Lane assist', 'Blind spot monitoring (model equipment)', '360-degree surround view (model equipment)'],
    desc: 'The extended-wheelbase Bentayga EWB Azure with the 524 hp twin-turbo V8, presented as a demonstration example of the 2024 manufacturer specification.',
  },
];

function vehicleRow(v) {
  const spec = {
    make: v.brand, model: v.model, year: String(v.year), trim: v.trim,
    exteriorColour: v.exterior_color, interiorColour: v.interior_color, bodyType: v.body_type,
    engineCapacity: v.spec.engineCapacity, engineType: v.spec.engineType, horsepower: v.spec.horsepower,
    fuel: v.fuel, transmission: v.transmission,
    drivetrain: v.spec.drivetrain, doors: v.spec.doors, seats: v.spec.seats,
    airConditioning: v.spec.airConditioning, navigation: v.spec.navigation,
    reverseCamera: v.spec.reverseCamera, parkingSensors: v.spec.parkingSensors,
    sunroof: v.spec.sunroof, alloyWheels: v.spec.alloyWheels,
    safetyFeatures: v.safety.join('; '), otherEquipment: v.features.join('; '),
    countryOfOrigin: v.spec.countryOfOrigin, isDemo: 'true',
  };
  return {
    slug: v.slug, status: 'published', brand: v.brand, model: v.model, year: v.year,
    price: v.price, market_value_estimate: v.market,
    currency: 'USD', mileage: null, engine: v.engine, transmission: v.transmission, fuel: v.fuel,
    body_type: v.body_type, exterior_color: v.exterior_color, interior_color: v.interior_color,
    vin: null, condition: 'Demonstration listing — manufacturer specification example',
    registration: '', location: 'Garland, TX, USA',
    description: DEMO_NOTE + '\n\n' + v.desc,
    features: v.features, safety_features: v.safety,
    ownership_info: '', inspection_status: 'none',
    inspection_report: JSON.stringify({ __spec: spec, notes: '' }),
    category: v.category, is_featured: v.is_featured,
  };
}

async function req(path, opts = {}) {
  const headers = { ...H, ...(opts.method && opts.method !== 'GET' ? { Prefer: 'return=representation' } : {}), ...(opts.headers || {}) };
  const r = await fetch(BASE + path, { ...opts, headers });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path} -> ${r.status}: ${String(t).slice(0, 300)}`);
  return j;
}

let created = 0, updated = 0, mediaAdded = 0;
for (const v of V) {
  const row = vehicleRow(v);
  if (DRY) { console.log('[dry]', v.slug, JSON.stringify({ price: row.price, market: row.market_value_estimate, vin: row.vin, mileage: row.mileage })); continue; }
  const existing = await req(`vehicles?slug=eq.${v.slug}&select=id,slug`);
  let id;
  if (existing && existing.length) {
    id = existing[0].id;
    await req(`vehicles?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) });
    updated++;
  } else {
    const ins = await req('vehicles', { method: 'POST', body: JSON.stringify([row]) });
    id = ins[0].id; created++;
  }
  const media = await req(`media?vehicle_id=eq.${id}&select=id,url`);
  const url = `https://www.youtube.com/watch?v=${v.youtube}`;
  if (!(media || []).some((m) => m.url === url)) {
    await req('media', {
      method: 'POST',
      body: JSON.stringify([{
        vehicle_id: id, type: 'video', url,
        thumb_url: `https://i.ytimg.com/vi/${v.youtube}/hqdefault.jpg`,
        caption: 'Reference presentation video — not this vehicle (demonstration listing)',
        category: 'video', position: 0, is_video_cover: false,
      }]),
    });
    mediaAdded++;
  }
  console.log(`${existing && existing.length ? 'updated' : 'created'} #${id} ${v.slug}`);
}
if (!DRY) {
  const check = await req('vehicles?slug=like.*-demo&select=id,slug,vin,mileage&order=slug.asc');
  console.log(`\nDemo listings in database: ${(check || []).length} (expected 10)`);
  for (const c of check || []) console.log(`  #${c.id} ${c.slug} vin=${c.vin || '—'} mileage=${c.mileage ?? '—'}`);
  console.log(`created=${created} updated=${updated} mediaAdded=${mediaAdded}`);
}
