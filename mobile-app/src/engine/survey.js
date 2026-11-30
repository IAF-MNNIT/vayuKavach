// ============================================================================
// Survey analytics: everything the engine extracts from the RTA-26 questionnaire.
// Mirrored in Java: SurveyAnalytics.java
// ============================================================================
import * as S from './stats';
import { extractThemes, topTerms } from './text';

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

// Inside vs outside campus behaviour pairs.
// safeLow: 1 (Always) is the safe answer. Otherwise 5 (Never) is safe.
// strict: only the single safest answer counts as compliant (zero tolerance).
export const PAIRS = [
  { key: 'helmet', label: 'Helmet / seat-belt (self)', inside: 'q7', outside: 'q8', safeLow: true, strict: false },
  { key: 'pillion', label: 'Pillion / co-passenger protection', inside: 'q9', outside: 'q10', safeLow: true, strict: false },
  { key: 'phone', label: 'Mobile phone while driving', inside: 'q11', outside: 'q12', safeLow: false, strict: false },
  { key: 'alcohol', label: 'Driving after alcohol', inside: 'q13', outside: 'q14', safeLow: false, strict: true },
  { key: 'fatigue', label: 'Driving while sleepy / tired', inside: 'q15', outside: 'q16', safeLow: false, strict: false },
];
// Perception (Q6 item) vs own behaviour outside campus
export const KNOW_DO = [
  { key: 'phone', label: 'Mobile phone use', perception: 'q6_9', behaviour: 'q12', pair: 'phone' },
  { key: 'alcohol', label: 'Drunk driving', perception: 'q6_10', behaviour: 'q14', pair: 'alcohol' },
  { key: 'fatigue', label: 'Fatigue', perception: 'q6_12', behaviour: 'q16', pair: 'fatigue' },
];

export function isCompliant(pair, v) {
  if (pair.safeLow) return pair.strict ? v === 1 : v <= 2;
  return pair.strict ? v === 5 : v >= 4;
}
// 0 (safest) .. 1 (riskiest)
export function riskOf(pair, v) { return pair.safeLow ? (v - 1) / 4 : (5 - v) / 4; }

function num(r, k) { const x = r[k]; if (x === null || x === undefined || x === '') return null; const v = Number(x); return isFinite(v) && v >= 1 && v <= 5 && Math.floor(v) === v ? v : null; }
function vals(rows, k) { const a = []; for (const r of rows) { const v = num(r, k); if (v !== null) a.push(v); } return a; }

function catBlock(rows, key, options) {
  const n = rows.length; const counts = S.countBy(rows.map(r => r[key]), options);
  return {
    key, n,
    items: options.map(o => {
      const c = counts[o] || 0; const ci = S.wilson(c, n);
      return { label: o, count: c, pct: n ? c / n : 0, ciLo: ci[0], ciHi: ci[1] };
    }),
  };
}

function likertItem(rows, id, label, short, reverse) {
  // reverse=true: for Q17 (1=Always) we convert to a "contribution frequency" score 6-v so higher = more often
  const raw = vals(rows, id); const a = reverse ? raw.map(v => 6 - v) : raw;
  const dist = [0, 0, 0, 0, 0]; for (const v of a) dist[v - 1]++;
  const n = a.length; const t2 = dist[3] + dist[4], b2 = dist[0] + dist[1];
  const ci = S.meanCI(a), t2ci = S.wilson(t2, n);
  return {
    id, label, short, n,
    mean: S.mean(a), sd: S.sd(a), median: S.median(a), q1: S.quantile(a, 0.25), q3: S.quantile(a, 0.75),
    ciLo: ci[0], ciHi: ci[1], t2b: n ? t2 / n : 0, t2bLo: t2ci[0], t2bHi: t2ci[1], b2b: n ? b2 / n : 0,
    netScore: n ? (t2 - b2) / n : 0, dist, consensus: S.consensus(dist),
  };
}

function scaleBlock(rows, ids, labels, shorts, reverse) {
  const items = ids.map((id, i) => likertItem(rows, id, labels ? labels[i] : shorts[i], shorts[i], reverse));
  const complete = rows.filter(r => ids.every(id => num(r, id) !== null));
  const matrix = complete.map(r => ids.map(id => reverse ? 6 - num(r, id) : num(r, id)));
  const cr = S.cronbach(matrix);
  items.forEach((it, i) => { it.alphaIfDeleted = cr.ifDeleted[i]; it.itemTotal = cr.itemTotal[i]; });
  const order = items.map((it, i) => i).sort((a, b) => (items[b].mean - items[a].mean) || (items[b].t2b - items[a].t2b) || (a - b));
  order.forEach((idx, r) => { items[idx].rank = r + 1; });
  // Spearman correlation matrix + strongest pairs
  const k = ids.length; const corr = []; const pairs = [];
  for (let i = 0; i < k; i++) { corr.push(new Array(k).fill(1)); }
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
    const x = matrix.map(r => r[i]), y = matrix.map(r => r[j]);
    const s = S.spearman(x, y); const rho = isFinite(s.rho) ? s.rho : 0;
    corr[i][j] = rho; corr[j][i] = rho;
    pairs.push({ a: shorts[i], b: shorts[j], ia: i, ib: j, rho, p: s.p });
  }
  pairs.sort((x, y) => Math.abs(y.rho) - Math.abs(x.rho) || x.ia - y.ia || x.ib - y.ib);
  // overall respondent-level index (0..1)
  const respIdx = matrix.map(r => (S.mean(r) - 1) / 4);
  return {
    items, order, nComplete: matrix.length, alpha: cr.alpha,
    corr, topPairs: pairs.slice(0, 6), indexMean: S.mean(respIdx), indexValues: respIdx,
  };
}

export function rankCategory(rank) { return OFFICER_RANKS.indexOf(rank) >= 0 ? 'Officers' : 'Airmen'; }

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
  const out = { n, nTotal: rowsAll.length, marginOfError: n ? 1.959964 * Math.sqrt(0.25 / n) : null };
  if (n === 0) return out;

  out.demographics = {
    q1: catBlock(rows, 'q1', OPTIONS.q1), q2: catBlock(rows, 'q2', OPTIONS.q2), q3: catBlock(rows, 'q3', OPTIONS.q3),
    q4: catBlock(rows, 'q4', OPTIONS.q4), q5: catBlock(rows, 'q5', OPTIONS.q5), command: catBlock(rows, 'command', OPTIONS.command),
    rankGroup: catBlock(rows.map(r => ({ g: rankCategory(r.rank) })), 'g', ['Officers', 'Airmen']),
  };
  out.unlicensedPct = out.demographics.q1.items[1].pct;

  out.q6 = scaleBlock(rows, Q6, Q6_LABEL, Q6_SHORT, false);
  out.q17 = scaleBlock(rows, Q17, Q17_LABEL, Q17_SHORT, true);

  // ---------- Inside vs outside campus (paired) ----------
  const pairRes = PAIRS.map(p => {
    const both = rows.filter(r => num(r, p.inside) !== null && num(r, p.outside) !== null);
    const ins = both.map(r => num(r, p.inside)), outs = both.map(r => num(r, p.outside));
    // transform to risk scale so a positive shift always means "riskier outside"
    const ri = ins.map(v => riskOf(p, v)), ro = outs.map(v => riskOf(p, v));
    const w = S.wilcoxonSignedRank(ri, ro);
    let bc = 0, cb = 0, ci = 0, co = 0; // McNemar: compliant inside & not outside (b) vs reverse (c)
    for (let i = 0; i < both.length; i++) {
      const a = isCompliant(p, ins[i]), b = isCompliant(p, outs[i]);
      if (a) ci++; if (b) co++;
      if (a && !b) bc++; if (!a && b) cb++;
    }
    const m = both.length; const ciIn = S.wilson(ci, m), ciOut = S.wilson(co, m);
    const distIn = [0, 0, 0, 0, 0], distOut = [0, 0, 0, 0, 0];
    ins.forEach(v => distIn[v - 1]++); outs.forEach(v => distOut[v - 1]++);
    return {
      key: p.key, label: p.label, inside: p.inside, outside: p.outside, n: m,
      complianceIn: m ? ci / m : 0, complianceInLo: ciIn[0], complianceInHi: ciIn[1],
      complianceOut: m ? co / m : 0, complianceOutLo: ciOut[0], complianceOutHi: ciOut[1],
      gapPts: m ? (ci - co) / m : 0, riskIn: S.mean(ri), riskOut: S.mean(ro), distIn, distOut,
      wilcoxon: { n: w.n, z: w.z, p: w.p, r: w.r, worseOutside: w.pos, betterOutside: w.neg, signP: w.signP },
      mcnemar: { lostOutside: bc, gainedOutside: cb, p: S.binomTwoSidedHalf(bc, bc + cb) },
    };
  });
  const q = S.benjaminiHochberg(pairRes.map(r => r.wilcoxon.p));
  pairRes.forEach((r, i) => { r.wilcoxon.q = q[i]; });
  out.campusGap = pairRes;

  // ---------- Self vs pillion (outside) ----------
  const sp = rows.filter(r => num(r, 'q8') !== null && num(r, 'q10') !== null);
  const wsp = S.wilcoxonSignedRank(sp.map(r => num(r, 'q8')), sp.map(r => num(r, 'q10')));
  out.selfVsPillion = { n: sp.length, selfMean: S.mean(sp.map(r => num(r, 'q8'))), pillionMean: S.mean(sp.map(r => num(r, 'q10'))), z: wsp.z, p: wsp.p, r: wsp.r, pillionWorse: wsp.pos };

  // ---------- Personal Risk Index (0-100) ----------
  const riskRows = rows.filter(r => PAIRS.every(p => num(r, p.outside) !== null && num(r, p.inside) !== null));
  const idxOut = riskRows.map(r => 100 * S.mean(PAIRS.map(p => riskOf(p, num(r, p.outside)))));
  const idxIn = riskRows.map(r => 100 * S.mean(PAIRS.map(p => riskOf(p, num(r, p.inside)))));
  const bins = [0, 0, 0, 0, 0];
  idxOut.forEach(v => { bins[Math.min(4, Math.floor(v / 20))]++; });
  const seg = { low: 0, moderate: 0, high: 0 };
  idxOut.forEach(v => { if (v < 25) seg.low++; else if (v < 50) seg.moderate++; else seg.high++; });
  const groupTest = (key, options) => {
    const groups = options.map(op => idxOut.filter((v, i) => riskRows[i][key] === op));
    const kw = S.kruskalWallis(groups);
    return {
      key, groups: options.map((op, i) => ({ label: op, n: groups[i].length, median: groups[i].length ? S.median(groups[i]) : null, mean: groups[i].length ? S.mean(groups[i]) : null, q1: groups[i].length ? S.quantile(groups[i], 0.25) : null, q3: groups[i].length ? S.quantile(groups[i], 0.75) : null, min: groups[i].length ? Math.min.apply(null, groups[i]) : null, max: groups[i].length ? Math.max.apply(null, groups[i]) : null })),
      h: kw.h, df: kw.df, p: kw.p, epsilon2: kw.epsilon2,
    };
  };
  const rankG = ['Officers', 'Airmen'];
  const rg = rankG.map(g => idxOut.filter((v, i) => rankCategory(riskRows[i].rank) === g));
  const mwRank = S.mannWhitney(rg[0], rg[1]);
  const gender = OPTIONS.q4.map(g => idxOut.filter((v, i) => riskRows[i].q4 === g));
  const mwGender = S.mannWhitney(gender[0], gender[1]);
  const expOrd = riskRows.map(r => OPTIONS.q5.indexOf(r.q5) + 1);
  const ageOrd = riskRows.map(r => OPTIONS.q3.indexOf(r.q3) + 1);
  const wIdx = S.wilcoxonSignedRank(idxIn, idxOut);
  out.riskIndex = {
    n: riskRows.length, mean: S.mean(idxOut), sd: S.sd(idxOut), median: S.median(idxOut),
    q1: S.quantile(idxOut, 0.25), q3: S.quantile(idxOut, 0.75), min: Math.min.apply(null, idxOut), max: Math.max.apply(null, idxOut),
    insideMean: S.mean(idxIn), shift: { z: wIdx.z, p: wIdx.p, r: wIdx.r },
    histogram: bins, segments: seg, values: idxOut.map(v => S.round(v, 1)),
    byAge: groupTest('q3', OPTIONS.q3), byExperience: groupTest('q5', OPTIONS.q5), byVehicle: groupTest('q2', OPTIONS.q2),
    byRank: { officers: rg[0].length ? S.median(rg[0]) : null, airmen: rg[1].length ? S.median(rg[1]) : null, nOfficers: rg[0].length, nAirmen: rg[1].length, z: mwRank.z, p: mwRank.p, r: mwRank.r },
    byGender: { male: gender[0].length ? S.median(gender[0]) : null, female: gender[1].length ? S.median(gender[1]) : null, nMale: gender[0].length, nFemale: gender[1].length, p: mwGender.p },
    experienceTrend: S.spearman(expOrd, idxOut), ageTrend: S.spearman(ageOrd, idxOut),
  };

  // ---------- Knowing-doing gap ----------
  out.knowingDoing = KNOW_DO.map(k => {
    const pair = PAIRS.filter(p => p.key === k.pair)[0];
    const aware = rows.filter(r => num(r, k.perception) !== null && num(r, k.perception) >= 4 && num(r, k.behaviour) !== null);
    const still = aware.filter(r => !isCompliant(pair, num(r, k.behaviour))).length;
    const ci = S.wilson(still, aware.length);
    const all = rows.filter(r => num(r, k.perception) !== null && num(r, k.behaviour) !== null);
    const rs = S.spearman(all.map(r => num(r, k.perception)), all.map(r => riskOf(pair, num(r, k.behaviour))));
    return { key: k.key, label: k.label, aware: aware.length, stillDo: still, pct: aware.length ? still / aware.length : 0, ciLo: ci[0], ciHi: ci[1], rho: rs.rho, p: rs.p };
  });

  // ---------- Human vs environment attribution ----------
  const hv = rows.filter(r => Q6.some(id => num(r, id) !== null) && Q17.some(id => num(r, id) !== null));
  const hIdx = hv.map(r => (S.mean(Q6.map(id => num(r, id)).filter(v => v !== null)) - 1) / 4);
  const eIdx = hv.map(r => (S.mean(Q17.map(id => num(r, id)).filter(v => v !== null).map(v => 6 - v)) - 1) / 4);
  const wa = S.wilcoxonSignedRank(eIdx, hIdx);
  out.attribution = { n: hv.length, human: S.mean(hIdx), environment: S.mean(eIdx), z: wa.z, p: wa.p, r: wa.r, humanHigher: wa.pos };

  // ---------- Q18 ----------
  const q18 = catBlock(rows, 'q18', OPTIONS.q18);
  const q18counts = q18.items.filter(i => i.label !== 'Other' || i.count > 0).map(i => i.count);
  q18.gof = S.chiSquareGOF(q18counts);
  q18.evenness = S.evenness(q18counts);
  const tab = OPTIONS.q2.map(v => OPTIONS.q18.map(c => rows.filter(r => r.q2 === v && r.q18 === c).length));
  q18.byVehicle = Object.assign({ rows: OPTIONS.q2, cols: OPTIONS.q18, table: tab }, S.chiSquareIndependence(tab));
  // collapse to Behaviour vs Non-behaviour x Officers vs Airmen (2x2 Fisher)
  const ob = rows.filter(r => rankCategory(r.rank) === 'Officers' && r.q18 === 'Driver behavior').length;
  const on = rows.filter(r => rankCategory(r.rank) === 'Officers' && r.q18 !== 'Driver behavior').length;
  const ab = rows.filter(r => rankCategory(r.rank) === 'Airmen' && r.q18 === 'Driver behavior').length;
  const an = rows.filter(r => rankCategory(r.rank) === 'Airmen' && r.q18 !== 'Driver behavior').length;
  q18.behaviourByRank = { officersBehaviour: ob, officersOther: on, airmenBehaviour: ab, airmenOther: an, p: S.fisherExact(ob, on, ab, an) };
  q18.otherTexts = rows.filter(r => r.q18 === 'Other' && r.q18_other).map(r => r.q18_other);
  out.q18 = q18;

  // ---------- Q19 multi-select ----------
  const L = OPTIONS.q19; const sel = rows.map(r => Array.isArray(r.q19) ? r.q19 : []);
  const q19items = L.map(l => { const c = sel.filter(s => s.indexOf(l) >= 0).length; const ci = S.wilson(c, n); return { label: l, count: c, pct: c / n, ciLo: ci[0], ciHi: ci[1] }; });
  const co = L.map(a => L.map(b => sel.filter(s => s.indexOf(a) >= 0 && s.indexOf(b) >= 0).length));
  const q19pairs = [];
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    if (co[i][j] < 2) continue;
    const lift = (co[i][j] / n) / ((q19items[i].count / n) * (q19items[j].count / n));
    q19pairs.push({ a: L[i], b: L[j], count: co[i][j], lift, ia: i, ib: j });
  }
  q19pairs.sort((x, y) => y.count - x.count || y.lift - x.lift || x.ia - y.ia || x.ib - y.ib);
  const ranked = q19items.map((it, i) => i).sort((a, b) => q19items[b].count - q19items[a].count || a - b);
  out.q19 = { items: q19items, ranking: ranked, avgSelected: S.mean(sel.map(s => s.length)), cooccurrence: co, topPairs: q19pairs.slice(0, 5), otherTexts: rows.filter(r => r.q19_other).map(r => r.q19_other) };

  // ---------- Q20 open text ----------
  const texts = rows.map(r => (r.q20 || '').trim()).filter(t => t.length > 0);
  out.q20 = { n: texts.length, themes: extractThemes(texts), terms: topTerms(texts, 12), samples: texts.slice(-5).reverse() };

  // ---------- test battery with FDR ----------
  const tests = [];
  pairRes.forEach(r => tests.push({ name: 'Wilcoxon signed-rank: ' + r.label + ' inside vs outside', p: r.wilcoxon.p, effect: r.wilcoxon.r }));
  tests.push({ name: 'Wilcoxon: overall risk index inside vs outside', p: wIdx.p, effect: wIdx.r });
  tests.push({ name: 'Kruskal-Wallis: risk index by age group', p: out.riskIndex.byAge.p, effect: out.riskIndex.byAge.epsilon2 });
  tests.push({ name: 'Kruskal-Wallis: risk index by experience', p: out.riskIndex.byExperience.p, effect: out.riskIndex.byExperience.epsilon2 });
  tests.push({ name: 'Kruskal-Wallis: risk index by vehicle type', p: out.riskIndex.byVehicle.p, effect: out.riskIndex.byVehicle.epsilon2 });
  tests.push({ name: 'Mann-Whitney: risk index Officers vs Airmen', p: mwRank.p, effect: mwRank.r });
  tests.push({ name: 'Chi-square GOF: Q18 consensus on single biggest cause', p: q18.gof.p, effect: null });
  tests.push({ name: 'Chi-square: Q18 cause x vehicle type', p: q18.byVehicle.p, effect: q18.byVehicle.cramersV });
  tests.push({ name: 'Wilcoxon: human vs environmental attribution', p: wa.p, effect: wa.r });
  const tq = S.benjaminiHochberg(tests.map(t => isFinite(t.p) ? t.p : 1));
  tests.forEach((t, i) => { t.q = tq[i]; });
  out.tests = tests;
  return out;
}
