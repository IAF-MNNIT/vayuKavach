// Generates deterministic, realistic seed data: 15 surveys + 8 accident reports.
// Usage: node scripts/generate-seed.mjs   (writes into mobile-app/src/data and backend-node/data)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let seed = 20261130;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const clamp = v => Math.max(1, Math.min(5, Math.round(v)));
const jitter = (base, spread = 1) => clamp(base + (rnd() * 2 - 1) * spread);
const pick = a => a[Math.floor(rnd() * a.length)];

// [rank, command, q2, q3, q4, q5, riskiness 0..1]
const people = [
  ['Squadron Leader', 'WAC', 'BOTH', '26-35', 'Male', '6-15 Years', 0.25],
  ['Corporal', 'WAC', 'TWO WHEELER', '18-25', 'Male', 'Less than 5 Year', 0.75],
  ['Sergeant', 'SWAC', 'TWO WHEELER', '26-35', 'Male', '6-15 Years', 0.5],
  ['Wing Commander', 'CAC', 'FOUR WHEELER', '36-45', 'Male', 'More than 15 Years', 0.1],
  ['Leading Aircraftsman', 'EAC', 'TWO WHEELER', '18-25', 'Male', 'Less than 5 Year', 0.85],
  ['Flight Lieutenant', 'WAC', 'BOTH', '26-35', 'Female', '6-15 Years', 0.2],
  ['Warrant Officer', 'TC', 'FOUR WHEELER', '46-55', 'Male', 'More than 15 Years', 0.15],
  ['Agniveervayu', 'SWAC', 'TWO WHEELER', '18-25', 'Male', 'Less than 5 Year', 0.7],
  ['Flying Officer', 'EAC', 'TWO WHEELER', '18-25', 'Female', 'Less than 5 Year', 0.45],
  ['Junior Warrant Officer', 'MC', 'BOTH', '36-45', 'Male', 'More than 15 Years', 0.3],
  ['Corporal', 'CAC', 'BOTH', '26-35', 'Male', '6-15 Years', 0.55],
  ['Group Captain', 'WAC', 'FOUR WHEELER', '46-55', 'Male', 'More than 15 Years', 0.05],
  ['Sergeant', 'EAC', 'TWO WHEELER', '26-35', 'Male', '6-15 Years', 0.6],
  ['Leading Aircraftsman', 'SAC', 'TWO WHEELER', '18-25', 'Male', 'Less than 5 Year', 0.8],
  ['Squadron Leader', 'SAC', 'FOUR WHEELER', '36-45', 'Female', '6-15 Years', 0.2],
];
const q6Base = [4.6, 4.4, 4.1, 3.8, 3.5, 4.0, 3.3, 3.0, 4.2, 4.3, 2.8, 3.9, 3.1, 3.4, 3.6, 2.6];
// Q17 raw (1 = Always ... 5 = Never)
const q17Base = [1.8, 2.6, 2.9, 2.3, 2.4, 2.0, 2.7, 3.0, 2.5, 2.2, 2.1, 1.9, 3.2];
const q18Opts = ['Driver behavior', 'Driver behavior', 'Driver behavior', 'Driver behavior', 'Poor road conditions', 'Poor road conditions', 'Weak enforcement', 'Poor vehicle condition', 'Weather conditions'];
const q19Opts = ['Stricter penalties for violations', 'Better driver education and training', 'Improved road maintenance', 'Better traffic policing', 'More cameras and automated enforcement', 'Awareness campaigns', 'Better public transport to reduce vehicle numbers', 'Improved road signage and lighting', 'Regular vehicle inspection'];
const q19W = [5, 4, 4, 3, 4, 2, 1, 2, 1];
const comments = [
  'Youngsters ride fast on leave and skip helmets once they are outside the gate.',
  'Stray cattle on the highway at night with no street lights.',
  'Using mobile phone for navigation while riding is very common.',
  'Heavy trucks overtaking from the wrong side on the NH stretch.',
  'Potholes near the market road and no signage for speed breakers.',
  'Fatigue after night duty when people drive home on leave.',
  'Police checking is weak outside, so people do not wear helmets.',
  'Fog in winter mornings reduces visibility badly.',
  'Rush to reach home quickly before leave ends.',
  'Lack of proper training for new two wheeler riders.',
  'Drunk driving during weekend parties outside campus.',
  'Brakes and tyres of old bikes are not maintained.',
  'Pedestrians crossing randomly as there is no footpath.',
  'Overspeeding on the bypass road late evening.',
  'Phone calls while driving and lane cutting in traffic.',
];
const now = Date.parse('2026-11-30T09:00:00Z');
const surveys = people.map((p, i) => {
  const risk = p[6];
  const concern = rnd(); // latent 'safety concern' trait drives coherent Likert answers
  const r = { id: 'SRV-' + String(1001 + i), timestamp: new Date(now - (58 - i * 4) * 86400000 - Math.floor(rnd() * 8) * 3600000).toISOString(), rank: p[0], command: p[1], q1: i === 7 ? 'NO' : 'YES', q2: p[2], q3: p[3], q4: p[4], q5: p[5] };
  q6Base.forEach((b, k) => { r['q6_' + (k + 1)] = jitter(b + (concern - 0.5) * 1.8, 0.6); });
  // inside campus: mostly safe; outside: riskier proportional to risk
  r.q7 = jitter(1 + risk * 0.6, 0.4);
  r.q8 = jitter(1 + risk * 3.2, 0.6);
  r.q9 = jitter(1.2 + risk * 0.9, 0.5);
  r.q10 = jitter(1.5 + risk * 3.4, 0.6);
  r.q11 = jitter(5 - risk * 1.2, 0.4);
  r.q12 = jitter(5 - risk * 3.4, 0.6);
  r.q13 = jitter(5 - risk * 0.4, 0.2);
  r.q14 = jitter(5 - risk * 1.5, 0.4);
  r.q15 = jitter(5 - risk * 1.0, 0.5);
  r.q16 = jitter(5 - risk * 2.8, 0.6);
  q17Base.forEach((b, k) => { r['q17_' + (k + 1)] = jitter(b - (concern - 0.5) * 1.6, 0.6); });
  r.q18 = i === 9 ? 'Other' : pick(q18Opts);
  r.q18_other = i === 9 ? 'Stray animals on highways' : '';
  const chosen = []; const n19 = 2 + Math.floor(rnd() * 2);
  while (chosen.length < n19) {
    const tot = q19W.reduce((a, b) => a + b, 0); let x = rnd() * tot, k = 0;
    while (x > q19W[k]) { x -= q19W[k]; k++; }
    if (chosen.indexOf(q19Opts[k]) < 0) chosen.push(q19Opts[k]);
  }
  r.q19 = chosen; r.q19_other = '';
  r.q20 = comments[i];
  r.source = 'seed';
  return r;
});

const IST = '+05:30';
const acc = (id, date, loc, landmark, veh, cat, sev, weather, road, desc, anon, name, sid, lagH, cas, photo) => ({
  id, incidentAt: new Date(date + IST).toISOString(), reportedAt: new Date(Date.parse(date + IST) + lagH * 3600000).toISOString(),
  anonymous: anon, witnessName: anon ? '' : name, serviceId: anon ? '' : sid, location: loc, landmark, vehicleType: veh, vehicleCategory: cat,
  severity: sev, weather, roadCondition: road, description: desc, casualties: cas, photo: photo ? { uri: 'seed://photo-' + id + '.jpg', uploaded: true } : null, source: 'seed',
});
const accidents = [
  acc('ACC-2601', '2026-06-14T21:40:00', 'Palam Main Gate Junction', 'Outside Gate 2, near petrol pump', 'Both', 'Two-wheeler', 'Moderate Injury', 'Clear', 'Poorly Lit', 'Airman on motorcycle hit by speeding car while turning into the gate at night. Rider was not wearing a helmet.', false, 'Cpl R. Sharma', '912345-K', 2, 1, true),
  acc('ACC-2602', '2026-07-26T07:15:00', 'NH-48 Dhaula Kuan Flyover', 'Southbound ramp', 'Civilian', 'Four-wheeler', 'Minor', 'Rain', 'Wet / Slippery', 'Car skidded on wet ramp and grazed the divider. Driver was on phone call.', true, '', '', 5, 0, false),
  acc('ACC-2603', '2026-08-23T23:10:00', 'Palam Main Gate Junction', 'Service lane', 'IAF Vehicle', 'Heavy vehicle', 'Minor', 'Clear', 'Poorly Lit', 'IAF truck reversing in dark service lane hit a parked scooter. No injuries.', false, 'Sgt P. Nair', '781234-F', 12, 0, false),
  acc('ACC-2604', '2026-09-12T22:30:00', 'Subroto Park Ring Road', 'Near Army Public School crossing', 'Civilian', 'Two-wheeler', 'Critical', 'Clear', 'Potholes / Damaged', 'Two-wheeler hit a pothole at high speed and rider was thrown off. Pillion had no helmet. Rushed to Base Hospital.', true, '', '', 1, 2, true),
  acc('ACC-2605', '2026-10-17T06:20:00', 'Gurgaon Road Toll Plaza', 'Approach lane', 'Both', 'Four-wheeler', 'Moderate Injury', 'Fog / Mist', 'Good / Dry', 'Rear-end collision in dense fog; IAF staff car hit by a cab that was tailgating.', false, 'Fg Offr A. Verma', '33456-T', 3, 2, true),
  acc('ACC-2606', '2026-11-01T20:50:00', 'Palam Main Gate Junction', 'Opposite canteen', 'Civilian', 'Two-wheeler', 'Critical', 'Dust / Haze', 'Poorly Lit', 'Motorcycle jumped red light and collided with an auto. Rider returning from leave, appeared drunk.', true, '', '', 9, 1, false),
  acc('ACC-2607', '2026-11-15T23:30:00', 'NH-48 Dhaula Kuan Flyover', 'Merge point', 'Civilian', 'Two-wheeler', 'Moderate Injury', 'Clear', 'Under Construction', 'Bike rider lost control at construction diversion with no signage. Stray dog crossed suddenly.', false, 'LAC M. Khan', '998877-B', 20, 1, true),
  acc('ACC-2608', '2026-11-28T18:45:00', 'Sector 9 Market Road', 'Near ATM', 'IAF Vehicle', 'Pedestrian involved', 'Minor', 'Clear', 'Good / Dry', 'Slow-moving IAF jeep brushed a pedestrian crossing between parked cars. Illegal parking on both sides.', false, 'JWO S. Das', '665544-W', 1, 1, false),
];

// optional argument: a folder to write into instead (used by the parity tests, leaves the app's seed files alone)
const outDirs = process.argv[2] ? [path.resolve(process.argv[2])] : ['mobile-app/src/data', 'backend-node/data'].map(d => path.join(root, d));
for (const dir of outDirs) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'seedSurveys.json'), JSON.stringify(surveys, null, 2));
  fs.writeFileSync(path.join(dir, 'seedAccidents.json'), JSON.stringify(accidents, null, 2));
}
console.log('Seeded', surveys.length, 'surveys and', accidents.length, 'accidents');
