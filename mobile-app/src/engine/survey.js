// ============================================================================
// Road safety survey (RTA-26): how many people gave each answer to each question. Nothing is calculated on top
// of the answers. Mirrored in Java: SurveyAnalytics.java (tests/parity.test.js compares the two).
// ============================================================================
export const Q6 = [];
for (let i = 1; i <= 16; i++) Q6.push('q6_' + i);
export const Q17 = [];
for (let i = 1; i <= 13; i++) Q17.push('q17_' + i);

export const Q6_SHORT = ['Over-speeding', 'Rash driving', 'Wrong side', 'Red-light jumping', 'Lane indiscipline', 'Dangerous overtaking', 'Tailgating', 'No indicators', 'Mobile phone use', 'Drunk driving', 'Drowsy medication', 'Fatigue', 'Rules knowledge', 'Skill / training', 'Time pressure', 'Improper parking'];
export const Q17_SHORT = ['Potholes', 'Road design', 'Road signs', 'Street lighting', 'Low visibility', 'Congestion', 'Junction design', 'Pedestrian infra', 'Illegal parking', 'Stray animals', 'Weak enforcement', 'Vehicle growth', 'Vehicle condition'];

export const Q6_LABEL = ['Over Speeding', 'Rash or Aggressive driving', 'Wrong side driving', 'Jumping red lights', 'Not maintaining lane discipline', 'Dangerous overtaking', 'Following another vehicle too closely', 'Not giving indicators before turning', 'Using a mobile phone while driving', 'Driving after consuming alcohol', 'Driving after taking medicines or drugs that cause drowsiness', 'Driving when tired or sleepy', 'Lack of knowledge of traffic rules/signs', 'Lack of driving skill or training', 'Pressure to reach a destination quickly', 'Improper parking practices'];
export const Q17_LABEL = ['Potholes or damaged roads', 'Poor road design, sharp bends, or narrow roads', 'Inadequate or unclear road signs', 'Poor street lighting at night', 'Poor visibility due to fog, rain, or dust', 'Traffic congestion', 'Poorly designed intersections or junctions', 'Lack of pedestrian crossings or footpaths', 'Illegal parking on roads', 'Animals on the road', 'Weak traffic enforcement', 'Increase in number of vehicles', 'Poor Vehicle Condition'];

export const OPTIONS = {
  q1: ['YES', 'NO'],
  q2: ['TWO WHEELER', 'FOUR WHEELER', 'BOTH'],
  q3: ['18-25', '26-35', '36-45', '46-55', 'Above 55'],
  q4: ['Male', 'Female'],
  q5: ['Less than 5 Year', '6-15 Years', 'More than 15 Years'],
  q18: ['Driver behavior', 'Poor road conditions', 'Weak enforcement', 'Weather conditions', 'Poor vehicle condition', 'Other'],
  q19: ['Stricter penalties for violations', 'Better driver education and training', 'Improved road maintenance', 'Better traffic policing', 'More cameras and automated enforcement', 'Awareness campaigns', 'Better public transport to reduce vehicle numbers', 'Improved road signage and lighting', 'Regular vehicle inspection', 'Other'],
  command: ['WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'],
};
export const OFFICER_RANKS = ['Air Commodore', 'Group Captain', 'Wing Commander', 'Squadron Leader', 'Flight Lieutenant', 'Flying Officer'];

// Habits asked about inside and outside campus. The safe answer: safeLow, 1 (Always) and 2 (Most of the time) for
// helmets and pillion protection; otherwise 4 (Rarely) and 5 (Never). strict: only the single safest answer counts.
export const PAIRS = [
  { key: 'helmet', label: 'Helmet / seat-belt (self)', inside: 'q7', outside: 'q8', safeLow: true, strict: false },
  { key: 'pillion', label: 'Pillion / co-passenger protection', inside: 'q9', outside: 'q10', safeLow: true, strict: false },
  { key: 'phone', label: 'Mobile phone while driving', inside: 'q11', outside: 'q12', safeLow: false, strict: false },
  { key: 'alcohol', label: 'Driving after alcohol', inside: 'q13', outside: 'q14', safeLow: false, strict: true },
  { key: 'fatigue', label: 'Driving while sleepy / tired', inside: 'q15', outside: 'q16', safeLow: false, strict: false },
];
export function isCompliant(pair, v) {
  if (pair.safeLow) return pair.strict ? v === 1 : v <= 2;
  return pair.strict ? v === 5 : v >= 4;
}
export function rankCategory(rank) { return OFFICER_RANKS.indexOf(rank) >= 0 ? 'Officers' : 'Airmen'; }

function num(r, k) { const x = r[k]; if (x === null || x === undefined || x === '') return null; const v = Number(x); return isFinite(v) && v >= 1 && v <= 5 && Math.floor(v) === v ? v : null; }

// one question with fixed answers: people per answer
function catBlock(rows, key, options) {
  const n = rows.length;
  return { key, n, items: options.map(o => { let c = 0; for (const r of rows) if (r[key] === o) c++; return { label: o, count: c, pct: n ? c / n : 0 }; }) };
}

// one statement answered on the 1-5 scale: people per answer (dist[0] = answer 1), and the share of the two
// answers the charts count: 4 and 5 when `high`, else 1 and 2
function scaleItem(rows, id, label, short, high) {
  const dist = [0, 0, 0, 0, 0];
  for (const r of rows) { const v = num(r, id); if (v !== null) dist[v - 1]++; }
  const n = dist[0] + dist[1] + dist[2] + dist[3] + dist[4], k = high ? dist[3] + dist[4] : dist[0] + dist[1];
  return { id, label, short, n, dist, share: n ? k / n : 0 };
}

export function analyzeSurveys(rowsAll, opts) {
  const o = opts || {};
  const now = o.now || Date.now();
  const rows = rowsAll.filter(r => {
    if (o.rankGroup && o.rankGroup !== 'all' && rankCategory(r.rank) !== o.rankGroup) return false;
    if (o.command && o.command !== 'all' && r.command !== o.command) return false;
    if (o.days && o.days > 0) { const t = Date.parse(r.timestamp); if (isFinite(t) && now - t > o.days * 86400000) return false; }
    return true;
  });
  const n = rows.length;
  const out = { n, nTotal: rowsAll.length };
  if (n === 0) return out;

  out.demographics = {
    q1: catBlock(rows, 'q1', OPTIONS.q1), q2: catBlock(rows, 'q2', OPTIONS.q2), q3: catBlock(rows, 'q3', OPTIONS.q3),
    q4: catBlock(rows, 'q4', OPTIONS.q4), q5: catBlock(rows, 'q5', OPTIONS.q5), command: catBlock(rows, 'command', OPTIONS.command),
    rankGroup: catBlock(rows.map(r => ({ g: rankCategory(r.rank) })), 'g', ['Officers', 'Airmen']),
  };
  // Q6: 1 = not a cause ... 5 = very major cause; counted: major and very major
  out.q6 = { items: Q6.map((id, i) => scaleItem(rows, id, Q6_LABEL[i], Q6_SHORT[i], true)) };
  // Q17: 1 = always ... 5 = never; counted: always and most of the time
  out.q17 = { items: Q17.map((id, i) => scaleItem(rows, id, Q17_LABEL[i], Q17_SHORT[i], false)) };
  // Q7-Q16: the same habit inside and outside campus, among the people who answered both
  out.habits = PAIRS.map(p => {
    const distIn = [0, 0, 0, 0, 0], distOut = [0, 0, 0, 0, 0]; let m = 0, safeIn = 0, safeOut = 0;
    for (const r of rows) {
      const a = num(r, p.inside), b = num(r, p.outside); if (a === null || b === null) continue;
      m++; distIn[a - 1]++; distOut[b - 1]++;
      if (isCompliant(p, a)) safeIn++; if (isCompliant(p, b)) safeOut++;
    }
    return { key: p.key, label: p.label, inside: p.inside, outside: p.outside, safeLow: p.safeLow, n: m, distIn, distOut, safeIn: m ? safeIn / m : 0, safeOut: m ? safeOut / m : 0 };
  });
  out.q18 = catBlock(rows, 'q18', OPTIONS.q18);
  // Q19: up to 3 answers per person; share of all respondents
  out.q19 = { n, items: OPTIONS.q19.map(l => { let c = 0; for (const r of rows) if (Array.isArray(r.q19) && r.q19.indexOf(l) >= 0) c++; return { label: l, count: c, pct: c / n }; }) };
  return out;
}
