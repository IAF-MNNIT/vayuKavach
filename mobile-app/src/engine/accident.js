// ============================================================================
// Road accident (witness) reports: how many reports gave each answer, where and when. Nothing is calculated on
// top of the report fields. Mirrored in Java: AccidentAnalytics.java (tests/parity.test.js compares the two).
// ============================================================================
export const SEVERITY = ['Minor', 'Moderate Injury', 'Critical'];
export const VEHICLE = ['IAF Vehicle', 'Civilian', 'Both'];
export const WEATHER = ['Clear', 'Rain', 'Fog / Mist', 'Dust / Haze'];
export const ROAD = ['Good / Dry', 'Wet / Slippery', 'Potholes / Damaged', 'Under Construction', 'Poorly Lit'];
export const CATEGORY = ['Two-wheeler', 'Four-wheeler', 'Heavy vehicle', 'Pedestrian involved'];
export const PERIODS = ['Night (00-06)', 'Morning (06-12)', 'Afternoon (12-18)', 'Evening (18-24)'];
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const IST = 19800000; // +05:30 in ms

export function istParts(ms) {
  const l = ms + IST; const day = Math.floor(l / 86400000);
  const msInDay = l - day * 86400000;
  const hour = msInDay / 3600000;
  const dow = ((day + 4) % 7 + 7) % 7;
  // civil date from days since epoch (Howard Hinnant algorithm)
  const z = day + 719468; const era = Math.floor(z / 146097); const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1; const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return { hour, dow, day, y, m, d, monthIndex: y * 12 + (m - 1) };
}

export function normLoc(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

// reports per answer of one field
function cat(rows, key, options) {
  const n = rows.length;
  return options.map(o => { let k = 0; for (const r of rows) if (r[key] === o) k++; return { label: o, count: k, pct: n ? k / n : 0 }; });
}

// reports per hour, part of the day and weekday (Indian time), and per month for the last 6 months
export function timeCounts(parts, now) {
  const byHour = new Array(24).fill(0), byPeriod = [0, 0, 0, 0], byDow = new Array(7).fill(0);
  for (const p of parts) { byHour[Math.floor(p.hour)]++; byPeriod[Math.floor(p.hour / 6)]++; byDow[p.dow]++; }
  const nowP = istParts(now), months = [];
  for (let i = 5; i >= 0; i--) months.push(nowP.monthIndex - i);
  return {
    temporal: { byHour, byPeriod, byDow },
    byMonth: { months: months.map(mi => Math.floor(mi / 12) + '-' + String(((mi % 12) + 12) % 12 + 1).padStart(2, '0')), counts: months.map(mi => parts.filter(p => p.monthIndex === mi).length) },
  };
}

export function analyzeAccidents(all, opts) {
  const o = opts || {}; const now = o.now || Date.now();
  const rows = all.filter(r => {
    const t = Date.parse(r.incidentAt);
    if (!isFinite(t)) return false;
    if (o.days && o.days > 0 && now - t > o.days * 86400000) return false;
    return true;
  });
  const n = rows.length;
  const out = { n, nTotal: all.length };
  if (n === 0) return out;

  out.severity = cat(rows, 'severity', SEVERITY);
  out.vehicleType = cat(rows, 'vehicleType', VEHICLE);
  out.weather = cat(rows, 'weather', WEATHER);
  out.road = cat(rows, 'roadCondition', ROAD);
  out.category = cat(rows, 'vehicleCategory', CATEGORY);
  let cas = 0; for (const r of rows) cas += Number(r.casualties) || 0;
  out.casualties = cas;

  // locations as typed (case and punctuation ignored), most reports first
  const groups = {}; const order = [];
  rows.forEach(r => { const k = normLoc(r.location); if (!k) return; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(r); });
  const locs = order.map(k => {
    const g = groups[k]; let latest = 0; g.forEach(r => { const t = Date.parse(r.incidentAt); if (t > latest) latest = t; });
    return { location: g[0].location, key: k, count: g.length, critical: g.filter(r => r.severity === 'Critical').length, share: g.length / n, latest: new Date(latest).toISOString(), ids: g.map(r => r.id) };
  });
  locs.sort((x, y) => (y.count - x.count) || (y.critical - x.critical) || (x.latest < y.latest ? 1 : x.latest > y.latest ? -1 : 0) || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  out.locations = locs; out.distinctLocations = order.length;

  Object.assign(out, timeCounts(rows.map(r => istParts(Date.parse(r.incidentAt))), now));

  const sorted = rows.slice().sort((x, y) => Date.parse(y.incidentAt) - Date.parse(x.incidentAt));
  out.recent = sorted.slice(0, 12).map(r => ({ id: r.id, incidentAt: r.incidentAt, location: r.location, severity: r.severity, vehicleType: r.vehicleType, vehicleCategory: r.vehicleCategory, weather: r.weather, roadCondition: r.roadCondition, anonymous: !!r.anonymous, reporter: r.anonymous ? 'Anonymous witness' : (r.witnessName || 'Witness'), description: r.description || '', hasPhoto: !!(r.photo && r.photo.uri) }));
  return out;
}
