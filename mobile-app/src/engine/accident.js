// ============================================================================
// Accident (3rd-party witness report) analytics. Mirrored in Java: AccidentAnalytics.java
// ============================================================================
import * as S from './stats';
import { extractThemes, topTerms } from './text';

export const SEVERITY = ['Minor', 'Moderate Injury', 'Critical'];
// EPDO-style weights (Equivalent Property-Damage-Only), standard road-safety engineering practice
export const EPDO = { 'Minor': 1, 'Moderate Injury': 3.5, 'Critical': 9.5 };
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

function cat(rows, key, options) {
  const n = rows.length; const c = S.countBy(rows.map(r => r[key]), options);
  return options.map(o => { const k = c[o] || 0; const ci = S.wilson(k, n); return { label: o, count: k, pct: n ? k / n : 0, ciLo: ci[0], ciHi: ci[1] }; });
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
  const w = rows.map(r => EPDO[r.severity] || 1);
  out.epdoTotal = S.sum(w); out.epdoMean = S.mean(w);
  out.casualties = S.sum(rows.map(r => Number(r.casualties) || 0));
  const injury = r => r.severity === 'Moderate Injury' || r.severity === 'Critical';
  out.injuryRate = rows.filter(injury).length / n;

  // severity x vehicle type
  const tab = VEHICLE.map(v => SEVERITY.map(s => rows.filter(r => r.vehicleType === v && r.severity === s).length));
  out.severityByVehicle = Object.assign({ rows: VEHICLE, cols: SEVERITY, table: tab }, S.chiSquareIndependence(tab));
  const tabW = WEATHER.map(v => SEVERITY.map(s => rows.filter(r => r.weather === v && r.severity === s).length));
  out.severityByWeather = Object.assign({ rows: WEATHER, cols: SEVERITY, table: tabW }, S.chiSquareIndependence(tabW));

  // adverse conditions -> injury relative risk
  const adverse = r => r.weather !== 'Clear' || (r.roadCondition && r.roadCondition !== 'Good / Dry');
  const a = rows.filter(r => adverse(r) && injury(r)).length, b = rows.filter(r => adverse(r) && !injury(r)).length;
  const c = rows.filter(r => !adverse(r) && injury(r)).length, d = rows.filter(r => !adverse(r) && !injury(r)).length;
  out.adverseRisk = Object.assign({ a, b, c, d, nAdverse: a + b, nClear: c + d, p: S.fisherExact(a, b, c, d) }, S.relativeRisk(a, b, c, d));

  // ---------- hotspots ----------
  const groups = {}; const order = [];
  rows.forEach(r => { const k = normLoc(r.location); if (!k) return; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(r); });
  const L = order.length; const expected = L ? n / L : 0;
  const hs = order.map(k => {
    const g = groups[k]; const count = g.length; const crit = g.filter(r => r.severity === 'Critical').length;
    const ep = S.sum(g.map(r => EPDO[r.severity] || 1)); const p = S.poissonUpper(count, expected);
    let tag = 'LOW';
    if (count >= 3 || (count >= 2 && crit >= 1) || (p < 0.05 && count >= 2)) tag = 'HIGH RISK';
    else if (count >= 2 || crit >= 1) tag = 'ELEVATED';
    let latest = 0; g.forEach(r => { const t = Date.parse(r.incidentAt); if (t > latest) latest = t; });
    return { location: g[0].location, key: k, count, critical: crit, epdo: ep, share: count / n, poissonP: p, tag, latest: new Date(latest).toISOString(), ids: g.map(r => r.id) };
  });
  hs.sort((x, y) => y.epdo - x.epdo || y.count - x.count || (x.key < y.key ? -1 : 1));
  out.hotspots = hs; out.distinctLocations = L;
  const top = hs.slice(0, Math.max(1, Math.ceil(L * 0.2)));
  out.concentration = { topLocations: top.length, shareOfIncidents: S.sum(top.map(h => h.count)) / n, shareOfEpdo: S.sum(top.map(h => h.epdo)) / out.epdoTotal };

  // ---------- temporal ----------
  const parts = rows.map(r => istParts(Date.parse(r.incidentAt)));
  const byHour = new Array(24).fill(0); parts.forEach(p => byHour[Math.floor(p.hour)]++);
  const byPeriod = [0, 0, 0, 0]; parts.forEach(p => byPeriod[Math.floor(p.hour / 6)]++);
  const byDow = new Array(7).fill(0); parts.forEach(p => byDow[p.dow]++);
  let best = -1, bestStart = 0;
  for (let h = 0; h < 24; h++) { const s = byHour[h] + byHour[(h + 1) % 24] + byHour[(h + 2) % 24]; if (s > best) { best = s; bestStart = h; } }
  const weekend = byDow[0] + byDow[6], weekday = n - weekend;
  const circ = S.circularHours(parts.map(p => p.hour));
  const dark = parts.filter(p => p.hour < 6 || p.hour >= 19).length;
  out.temporal = {
    byHour, byPeriod, byDow, peakWindow: { start: bestStart, end: (bestStart + 3) % 24, count: best, share: best / n },
    weekendRateRatio: weekday > 0 ? (weekend / 2) / (weekday / 5) : null, weekend, weekday,
    circular: circ, darkHours: dark, darkShare: dark / n, darkExpectedShare: 11 / 24, darkP: binomUpper(dark, n, 11 / 24),
    dowGof: S.chiSquareGOF(byDow), periodGof: S.chiSquareGOF(byPeriod),
  };

  // ---------- trend (last 6 IST months, inclusive of current) ----------
  const nowP = istParts(now); const months = [];
  for (let i = 5; i >= 0; i--) months.push(nowP.monthIndex - i);
  const mc = months.map(mi => parts.filter(p => p.monthIndex === mi).length);
  const reg = S.linreg(months.map((m, i) => i), mc);
  out.trend = { months: months.map(mi => (Math.floor(mi / 12)) + '-' + String(mi % 12 + 1).padStart(2, '0')), counts: mc, slope: reg.slope, p: reg.p, r2: reg.r2 };
  const times = rows.map(r => Date.parse(r.incidentAt)).sort((x, y) => x - y);
  const gaps = []; for (let i = 1; i < times.length; i++) gaps.push((times[i] - times[i - 1]) / 86400000);
  out.trend.meanGapDays = gaps.length ? S.mean(gaps) : null;
  const crits = rows.filter(r => r.severity === 'Critical').map(r => Date.parse(r.incidentAt));
  out.trend.daysSinceLastCritical = crits.length ? Math.max(0, Math.floor((now - Math.max.apply(null, crits)) / 86400000)) : null; // clamp: clocks ahead
  out.trend.daysSinceLast = Math.max(0, Math.floor((now - times[times.length - 1]) / 86400000));
  out.trend.last30 = rows.filter(r => now - Date.parse(r.incidentAt) <= 30 * 86400000).length;
  out.trend.prev30 = rows.filter(r => { const g = now - Date.parse(r.incidentAt); return g > 30 * 86400000 && g <= 60 * 86400000; }).length;

  // ---------- reporting quality ----------
  const lags = rows.map(r => (Date.parse(r.reportedAt) - Date.parse(r.incidentAt)) / 3600000).filter(x => isFinite(x) && x >= 0);
  out.reporting = {
    anonymousPct: rows.filter(r => r.anonymous).length / n,
    withPhotoPct: rows.filter(r => r.photo && r.photo.uri).length / n,
    medianLagHours: lags.length ? S.median(lags) : null,
    within24hPct: lags.length ? lags.filter(x => x <= 24).length / lags.length : null,
  };

  const texts = rows.map(r => r.description || '').filter(t => t.trim().length > 0);
  out.themes = extractThemes(texts); out.terms = topTerms(texts, 10);

  const sorted = rows.slice().sort((x, y) => Date.parse(y.incidentAt) - Date.parse(x.incidentAt));
  out.recent = sorted.slice(0, 12).map(r => ({ id: r.id, incidentAt: r.incidentAt, location: r.location, severity: r.severity, vehicleType: r.vehicleType, vehicleCategory: r.vehicleCategory, weather: r.weather, roadCondition: r.roadCondition, anonymous: !!r.anonymous, reporter: r.anonymous ? 'Anonymous witness' : (r.witnessName || 'Witness'), description: r.description || '', hasPhoto: !!(r.photo && r.photo.uri) }));
  return out;
}

// P(X >= k), X ~ Bin(n, p): is darkness over-represented?
export function binomUpper(k, n, p) { let s = 0; for (let i = k; i <= n; i++) s += S.binomPmf(i, n, p); return Math.min(1, s); }
