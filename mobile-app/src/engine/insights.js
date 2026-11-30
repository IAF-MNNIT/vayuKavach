// ============================================================================
// Plain-English insight generator (deterministic rules + templates, no AI).
// Mirrored in Java: Insights.java
// ============================================================================

export function fx(x, d) {
  if (x === null || x === undefined || !isFinite(x)) return 'n/a';
  const f = Math.pow(10, d); const r = Math.round(x * f) / f;
  return r.toFixed(d);
}
export function pc(x) { return (x === null || !isFinite(x)) ? 'n/a' : Math.round(x * 100) + '%'; }
export function fp(p) { if (p === null || p === undefined || !isFinite(p)) return 'p = n/a'; return p < 0.001 ? 'p < 0.001' : 'p = ' + fx(p, 3); }
export function sig(p) {
  if (!isFinite(p)) return 'not testable yet';
  if (p < 0.01) return 'highly significant';
  if (p < 0.05) return 'statistically significant';
  if (p < 0.10) return 'marginally significant';
  return 'not yet statistically significant';
}
export function eff(r) {
  if (!isFinite(r)) return 'unknown';
  const a = Math.abs(r);
  if (a < 0.1) return 'negligible'; if (a < 0.3) return 'small'; if (a < 0.5) return 'medium'; return 'large';
}
function cons(c) { return c >= 0.75 ? 'strong agreement' : (c >= 0.6 ? 'moderate agreement' : 'divided opinion'); }
function alphaWord(a) { return a >= 0.9 ? 'excellent' : a >= 0.8 ? 'good' : a >= 0.7 ? 'acceptable' : a >= 0.6 ? 'questionable' : 'poor'; }

function mk(list, id, scope, tone, priority, title, body, evidence) {
  list.push({ id, scope, tone, priority, title, body, evidence: evidence || '' });
}

export function surveyInsights(s) {
  const L = [];
  if (!s || !s.n) { mk(L, 's-empty', 'survey', 'info', 1, 'No survey responses yet', 'Submit the first questionnaire to unlock survey analytics.', ''); return L; }
  const n = s.n;
  if (n < 30) mk(L, 's-sample', 'survey', 'info', 20, 'Small sample: treat results as directional',
    'Insights are based on ' + n + ' responses. Any percentage shown carries a margin of error of about ±' + Math.round(s.marginOfError * 100) + ' points at 95% confidence. Patterns marked "significant" passed formal tests despite the small sample.',
    'MoE = 1.96·√(0.25/n)');

  if (s.unlicensedPct > 0) mk(L, 's-licence', 'survey', 'critical', 95, 'Unlicensed drivers in the sample',
    pc(s.unlicensedPct) + ' of respondents (' + s.demographics.q1.items[1].count + ' of ' + n + ') report that they do not hold a valid driving licence. This is a compliance gap in its own right.', '');

  // Q6 top / bottom / divided
  const q6 = s.q6; const top = q6.items[q6.order[0]]; const second = q6.items[q6.order[1]];
  mk(L, 's-q6-top', 'survey', 'warning', 80, top.short + ' is seen as the No. 1 behavioural cause',
    'Personnel rate "' + top.label + '" highest (mean ' + fx(top.mean, 2) + '/5). ' + pc(top.t2b) + ' call it a major or very major cause (95% CI ' + pc(top.t2bLo) + '–' + pc(top.t2bHi) + '), with ' + cons(top.consensus) + '. ' + second.short + ' follows closely (mean ' + fx(second.mean, 2) + ').',
    'Mean, top-2-box %, Wilson CI, Tastle–Wierman consensus = ' + fx(top.consensus, 2));
  let div = q6.items[0]; q6.items.forEach(it => { if (it.consensus < div.consensus) div = it; });
  if (div.consensus < 0.7) mk(L, 's-q6-div', 'survey', 'info', 40, 'Opinion is split on ' + div.short.toLowerCase(),
    'Responses on "' + div.label + '" are the most polarised of the 16 factors (consensus ' + fx(div.consensus, 2) + ' on a 0–1 scale, SD ' + fx(div.sd, 2) + '). This may point to a training or awareness gap rather than a settled view.', 'Tastle–Wierman consensus');
  const low = q6.items[q6.order[q6.order.length - 1]];
  mk(L, 's-q6-low', 'survey', 'info', 25, low.short + ' is rated the weakest cause',
    '"' + low.label + '" receives the lowest mean (' + fx(low.mean, 2) + '/5); only ' + pc(low.t2b) + ' consider it major.', '');
  if (q6.topPairs.length && Math.abs(q6.topPairs[0].rho) >= 0.5) {
    const p = q6.topPairs[0];
    mk(L, 's-q6-pair', 'survey', 'info', 30, p.a + ' and ' + p.b.toLowerCase() + ' are perceived together',
      'Personnel who rate ' + p.a.toLowerCase() + ' as a serious cause also tend to rate ' + p.b.toLowerCase() + ' as serious (Spearman ρ = ' + fx(p.rho, 2) + ', ' + fp(p.p) + '). A single combined awareness module could address both.', 'Spearman rank correlation');
  }
  if (isFinite(q6.alpha)) mk(L, 's-alpha', 'survey', 'info', 10, 'Behaviour scale reliability: ' + alphaWord(q6.alpha),
    'The 16 behavioural items form a ' + alphaWord(q6.alpha) + ' scale (Cronbach α = ' + fx(q6.alpha, 2) + '), so the combined "human-factor" score is ' + (q6.alpha >= 0.7 ? 'a reliable' : 'only an indicative') + ' summary.', 'Cronbach α');

  // Q17
  const q17 = s.q17; const et = q17.items[q17.order[0]];
  mk(L, 's-q17-top', 'survey', 'warning', 70, et.short + ' is the most frequent environmental factor',
    pc(et.t2b) + ' of personnel say "' + et.label.toLowerCase() + '" contributes to accidents always or most of the time when driving outside the campus (frequency score ' + fx(et.mean, 2) + '/5).', 'Reverse-coded frequency score (6 − response)');

  // Campus gap
  const gaps = s.campusGap.slice().sort((a, b) => b.gapPts - a.gapPts || (a.key < b.key ? -1 : 1));
  let anyGap = false;
  gaps.forEach(g => {
    if (g.gapPts < 0.1 || g.n < 3) return; anyGap = true;
    const tone = g.gapPts >= 0.2 ? 'critical' : 'warning';
    mk(L, 's-gap-' + g.key, 'survey', tone, 90 + Math.round(g.gapPts * 10), g.label + ': safety drops outside campus',
      'Compliance falls from ' + pc(g.complianceIn) + ' inside campus to ' + pc(g.complianceOut) + ' outside (' + Math.round(g.gapPts * 100) + ' points). ' + g.mcnemar.lostOutside + ' of ' + g.n + ' personnel follow the safe practice inside but not outside, and ' + g.mcnemar.gainedOutside + ' show the reverse. The shift is ' + sig(g.wilcoxon.p) + ' (' + fp(g.wilcoxon.p) + ') with a ' + eff(g.wilcoxon.r) + ' effect.',
      'Wilcoxon signed-rank z = ' + fx(g.wilcoxon.z, 2) + ', r = ' + fx(g.wilcoxon.r, 2) + ', BH q = ' + fx(g.wilcoxon.q, 3) + '; exact McNemar ' + fp(g.mcnemar.p));
  });
  if (!anyGap) mk(L, 's-gap-none', 'survey', 'positive', 60, 'Safety habits hold outside the campus',
    'No safety behaviour drops by 10 points or more between inside and outside campus. Discipline carries over well.', 'Paired compliance comparison');

  // Risk index
  const ri = s.riskIndex;
  if (ri && ri.n) {
    mk(L, 's-risk', 'survey', ri.mean >= 35 ? 'warning' : 'info', 75, 'Personal Risk Index: ' + Math.round(ri.mean) + '/100 outside vs ' + Math.round(ri.insideMean) + '/100 inside',
      'Combining helmet, pillion, phone, alcohol and fatigue habits, the average respondent scores ' + fx(ri.mean, 1) + ' outside campus versus ' + fx(ri.insideMean, 1) + ' inside (0 = safest). ' + ri.segments.high + ' respondent(s) fall in the high-risk band (50+), ' + ri.segments.moderate + ' moderate, ' + ri.segments.low + ' low. The inside-to-outside rise is ' + sig(ri.shift.p) + ' (' + fp(ri.shift.p) + ').',
      'Composite of 5 reverse-scaled behaviours; Wilcoxon signed-rank');
    const et2 = ri.experienceTrend;
    if (isFinite(et2.rho) && Math.abs(et2.rho) >= 0.3) mk(L, 's-exp', 'survey', et2.rho < 0 ? 'info' : 'warning', 55,
      et2.rho < 0 ? 'Risk falls with driving experience' : 'Experienced drivers take more risks',
      'There is a ' + (Math.abs(et2.rho) >= 0.5 ? 'strong' : 'moderate') + ' ' + (et2.rho < 0 ? 'negative' : 'positive') + ' link between years of driving and the risk index (ρ = ' + fx(et2.rho, 2) + ', ' + fp(et2.p) + '). ' + (et2.rho < 0 ? 'Newer drivers should be the priority audience for training.' : 'Complacency among veteran drivers may need attention.'), 'Spearman rank correlation');
    const ag = ri.byAge.groups.filter(g => g.n >= 2).sort((a, b) => b.median - a.median);
    if (ag.length >= 2) mk(L, 's-age', 'survey', 'info', 50, 'Age group ' + ag[0].label + ' carries the highest risk',
      'Median risk index is ' + fx(ag[0].median, 1) + ' for ages ' + ag[0].label + ' compared with ' + fx(ag[ag.length - 1].median, 1) + ' for ' + ag[ag.length - 1].label + '. Across all age groups the difference is ' + sig(ri.byAge.p) + ' (Kruskal–Wallis H = ' + fx(ri.byAge.h, 2) + ', ' + fp(ri.byAge.p) + ').', 'Kruskal–Wallis H, ε² = ' + fx(ri.byAge.epsilon2, 2));
    if (ri.byRank.nOfficers >= 2 && ri.byRank.nAirmen >= 2) mk(L, 's-rank', 'survey', 'info', 35, 'Officers vs Airmen risk profile',
      'Median risk index: Officers ' + fx(ri.byRank.officers, 1) + ', Airmen ' + fx(ri.byRank.airmen, 1) + '. The difference is ' + sig(ri.byRank.p) + ' (' + fp(ri.byRank.p) + ').', 'Mann–Whitney U');
  }

  // Knowing-doing gap
  s.knowingDoing.forEach(k => {
    if (k.aware < 3 || k.pct < 0.25) return;
    mk(L, 's-kd-' + k.key, 'survey', k.pct >= 0.4 ? 'critical' : 'warning', 85, 'Knowing–doing gap: ' + k.label.toLowerCase(),
      k.stillDo + ' of the ' + k.aware + ' personnel (' + pc(k.pct) + ', 95% CI ' + pc(k.ciLo) + '–' + pc(k.ciHi) + ') who rate ' + k.label.toLowerCase() + ' as a major cause still do it themselves outside campus. Awareness alone is not changing behaviour, so enforcement or peer accountability is needed.', 'Conditional proportion, Wilson CI');
  });

  // Pillion
  const sp = s.selfVsPillion;
  if (sp && sp.n >= 3 && sp.pillionMean - sp.selfMean >= 0.3) mk(L, 's-pillion', 'survey', 'warning', 65, 'Pillion riders are less protected than drivers',
    'Outside campus, drivers ensure helmet or seat-belt use for their pillion or co-passenger less consistently than for themselves (mean ' + fx(sp.pillionMean, 2) + ' vs ' + fx(sp.selfMean, 2) + ' on the 1 = Always scale; ' + fp(sp.p) + ').', 'Wilcoxon signed-rank Q8 vs Q10');

  // Attribution
  const at = s.attribution;
  if (at && at.n >= 3) {
    const humanFirst = at.human >= at.environment;
    mk(L, 's-attr', 'survey', 'info', 45, humanFirst ? 'Personnel blame driver behaviour more than roads' : 'Personnel blame roads more than drivers',
      'Normalised attribution index: human factors ' + pc(at.human) + ' vs environmental factors ' + pc(at.environment) + '. The difference is ' + sig(at.p) + ' (' + fp(at.p) + ').', 'Paired Wilcoxon on 0–1 normalised indices');
  }

  // Q18
  const q18 = s.q18; const t18 = q18.items.slice().sort((a, b) => b.count - a.count)[0];
  mk(L, 's-q18', 'survey', 'info', 68, '"' + t18.label + '" chosen as the single biggest reason',
    pc(t18.pct) + ' of respondents (' + t18.count + ' of ' + n + ') pick ' + t18.label.toLowerCase() + ' as the single biggest reason. The choices are ' + (q18.gof.p < 0.05 ? 'clearly concentrated rather than evenly spread' : 'fairly evenly spread with no clear consensus yet') + ' (χ² = ' + fx(q18.gof.chi2, 2) + ', ' + fp(q18.gof.p) + ').', 'Chi-square goodness-of-fit');

  // Q19
  const q19 = s.q19; const m1 = q19.items[q19.ranking[0]], m2 = q19.items[q19.ranking[1]];
  mk(L, 's-q19', 'survey', 'positive', 62, 'Preferred fix: ' + m1.label.toLowerCase(),
    pc(m1.pct) + ' of personnel select "' + m1.label + '", followed by "' + m2.label + '" (' + pc(m2.pct) + '). Respondents picked ' + fx(q19.avgSelected, 1) + ' measures on average.' +
    (q19.topPairs.length ? ' The most common combination is "' + q19.topPairs[0].a + '" + "' + q19.topPairs[0].b + '" (' + q19.topPairs[0].count + ' respondents, lift ' + fx(q19.topPairs[0].lift, 2) + ').' : ''), 'Endorsement rate, co-occurrence lift');

  // Q20
  if (s.q20 && s.q20.themes.length) {
    const th = s.q20.themes[0];
    mk(L, 's-q20', 'survey', 'info', 42, 'Open comments focus on ' + th.theme.toLowerCase(),
      th.count + ' of ' + s.q20.n + ' written comments (' + pc(th.pct) + ') mention ' + th.theme.toLowerCase() + (s.q20.themes[1] ? ', followed by ' + s.q20.themes[1].theme.toLowerCase() + ' (' + s.q20.themes[1].count + ')' : '') + '.', 'Dictionary-based theme coding');
  }
  return sortIns(L);
}

export function accidentInsights(a) {
  const L = [];
  if (!a || !a.n) { mk(L, 'a-empty', 'accident', 'info', 1, 'No accident reports yet', 'Witness reports will appear here as soon as they are filed.', ''); return L; }
  const n = a.n;
  const crit = a.severity[2].count, mod = a.severity[1].count;
  mk(L, 'a-total', 'accident', crit > 0 ? 'critical' : 'warning', 88, n + ' accidents reported, ' + crit + ' critical',
    'Witnesses have filed ' + n + ' reports: ' + a.severity[0].count + ' minor, ' + mod + ' with moderate injury and ' + crit + ' critical. ' + pc(a.injuryRate) + ' involved an injury. The severity-weighted harm score (EPDO) is ' + fx(a.epdoTotal, 1) + ', or ' + fx(a.epdoMean, 2) + ' per incident.', 'EPDO weights: Minor 1, Moderate 3.5, Critical 9.5');

  const hs = a.hotspots.filter(h => h.tag === 'HIGH RISK');
  if (hs.length) {
    const h = hs[0];
    mk(L, 'a-hot', 'accident', 'critical', 92, h.location + ' is a high-risk location',
      h.count + ' of ' + n + ' reports (' + pc(h.share) + ') come from ' + h.location + (h.critical ? ', including ' + h.critical + ' critical' : '') + '. If accidents were spread evenly across the ' + a.distinctLocations + ' reported locations, a count this high would occur with probability ' + fx(h.poissonP, 3) + '.' + (hs.length > 1 ? ' ' + (hs.length - 1) + ' other location(s) are also flagged high-risk.' : ''), 'Poisson upper-tail test vs uniform expectation');
  }
  if (a.distinctLocations >= 3) mk(L, 'a-conc', 'accident', 'info', 48, 'Harm is concentrated in a few places',
    'The worst ' + a.concentration.topLocations + ' location(s) (top 20%) account for ' + pc(a.concentration.shareOfIncidents) + ' of incidents and ' + pc(a.concentration.shareOfEpdo) + ' of severity-weighted harm, so targeted engineering or policing there has outsized value.', 'Pareto concentration on EPDO');

  const t = a.temporal; const fmtH = h => String(h).padStart(2, '0') + ':00';
  mk(L, 'a-time', 'accident', 'warning', 72, 'Peak danger window: ' + fmtH(t.peakWindow.start) + '–' + fmtH(t.peakWindow.end),
    pc(t.peakWindow.share) + ' of accidents happen in this 3-hour window. The circular mean time of incidents is ' + fmtClock(t.circular.meanHour) + '. Clustering in time is ' + sig(t.circular.p) + ' (Rayleigh ' + fp(t.circular.p) + ', R = ' + fx(t.circular.R, 2) + ').', 'Circular statistics on time-of-day');
  if (t.darkShare > t.darkExpectedShare + 0.1) mk(L, 'a-dark', 'accident', 'warning', 66, 'Over-representation after dark',
    pc(t.darkShare) + ' of incidents occur between 19:00 and 06:00, compared with ' + pc(t.darkExpectedShare) + ' expected if accidents were spread evenly across the day (' + fp(t.darkP) + ').', 'One-sided binomial test');
  if (t.weekendRateRatio !== null && t.weekendRateRatio >= 1.3) mk(L, 'a-wkend', 'accident', 'warning', 58, 'Weekends are riskier',
    'The daily accident rate on weekends is ' + fx(t.weekendRateRatio, 2) + '× the weekday rate (' + t.weekend + ' accidents over 2 weekend days vs ' + t.weekday + ' over 5 weekdays). This is consistent with leave and recreational travel.', 'Rate ratio per day-type');

  const ar = a.adverseRisk;
  if (ar.nAdverse >= 1 && ar.nClear >= 1) mk(L, 'a-adverse', 'accident', ar.rr >= 1.5 ? 'warning' : 'info', 55, 'Adverse conditions and injury',
    'In bad weather or on poor road surfaces, ' + pc(ar.riskExposed) + ' of accidents caused injury, compared with ' + pc(ar.riskUnexposed) + ' in clear, good conditions. The relative risk is ' + fx(ar.rr, 2) + ' (95% CI ' + fx(ar.lo, 2) + '–' + fx(ar.hi, 2) + '; Fisher ' + fp(ar.p) + ').', 'Relative risk, Katz log CI, Fisher exact');

  const vt = a.vehicleType.slice().sort((x, y) => y.count - x.count)[0];
  mk(L, 'a-veh', 'accident', 'info', 46, vt.label + ' involvement is most common',
    pc(vt.pct) + ' of reports involve ' + (vt.label === 'Both' ? 'both IAF and civilian vehicles' : vt.label.toLowerCase() + 's') + '. Severity ' + (a.severityByVehicle.p < 0.05 ? 'differs significantly' : 'does not differ significantly') + ' by vehicle type (χ² ' + fp(a.severityByVehicle.p) + ', Cramér V = ' + fx(a.severityByVehicle.cramersV, 2) + ')' + (a.severityByVehicle.lowExpectedPct > 0.2 ? '; with this few reports, treat the test as indicative.' : '.'), 'Chi-square test of independence');
  const tw = a.category[0];
  if (tw.count > 0) mk(L, 'a-2w', 'accident', tw.pct >= 0.4 ? 'warning' : 'info', 52, 'Two-wheelers in ' + pc(tw.pct) + ' of accidents',
    tw.count + ' of ' + n + ' reported accidents involve a two-wheeler (95% CI ' + pc(tw.ciLo) + '–' + pc(tw.ciHi) + ').', 'Wilson CI');

  const tr = a.trend;
  if (tr.last30 !== tr.prev30) mk(L, 'a-trend', 'accident', tr.last30 > tr.prev30 ? 'warning' : 'positive', 60,
    tr.last30 > tr.prev30 ? 'Reports are rising' : 'Reports are falling',
    tr.last30 + ' accident(s) in the last 30 days vs ' + tr.prev30 + ' in the 30 days before. The 6-month trend is ' + (tr.slope >= 0 ? '+' : '') + fx(tr.slope, 2) + ' accidents per month (' + fp(tr.p) + ').', 'OLS regression on monthly counts');
  if (tr.daysSinceLastCritical !== null) mk(L, 'a-crit', 'accident', tr.daysSinceLastCritical < 14 ? 'critical' : 'info', 50,
    tr.daysSinceLastCritical + ' days since the last critical accident', 'On average, reports arrive every ' + fx(tr.meanGapDays, 1) + ' days.', 'Inter-arrival times');

  const rp = a.reporting;
  mk(L, 'a-report', 'accident', 'info', 20, 'Reporting quality',
    pc(rp.anonymousPct) + ' of witnesses reported anonymously, ' + pc(rp.withPhotoPct) + ' attached a photo, and the median delay between incident and report was ' + fx(rp.medianLagHours, 1) + ' h (' + pc(rp.within24hPct) + ' within 24 h).', '');
  if (a.themes.length) mk(L, 'a-theme', 'accident', 'info', 40, 'Witness narratives mention ' + a.themes[0].theme.toLowerCase(),
    a.themes[0].count + ' of ' + n + ' incident descriptions refer to ' + a.themes[0].theme.toLowerCase() + (a.themes[1] ? '; ' + a.themes[1].theme.toLowerCase() + ' appears in ' + a.themes[1].count + '.' : '.'), 'Dictionary-based theme coding');
  return sortIns(L);
}

export function crossInsights(s, a) {
  const L = [];
  if (!s || !s.n || !a || !a.n) return L;
  const pot = s.q17.items[0]; const potAcc = a.road[2];
  mk(L, 'x-pothole', 'overview', 'info', 70, 'Perception vs reality: potholes',
    pc(pot.t2b) + ' of surveyed personnel say potholes contribute always or most of the time, and ' + pc(potAcc.pct) + ' of witnessed accidents actually happened on damaged roads. ' + (Math.abs(pot.t2b - potAcc.pct) <= 0.15 ? 'Perception matches field evidence.' : (pot.t2b > potAcc.pct ? 'Personnel may over-estimate this factor compared with field evidence.' : 'Field evidence suggests this factor is under-estimated.')), 'Survey Q17.1 vs accident road condition');
  const fat = s.q6.items[11];
  mk(L, 'x-night', 'overview', 'info', 65, 'Fatigue and night driving',
    pc(fat.t2b) + ' of personnel rate fatigue as a major cause, while ' + pc(a.temporal.darkShare) + ' of reported accidents occurred between 19:00 and 06:00, when fatigue is most likely.', 'Survey Q6.12 vs accident time-of-day');
  const tw = s.demographics.q2.items[0].pct + s.demographics.q2.items[2].pct;
  mk(L, 'x-2w', 'overview', a.category[0].pct > tw ? 'warning' : 'info', 60, 'Two-wheeler exposure vs accidents',
    pc(tw) + ' of surveyed personnel ride a two-wheeler (alone or with a car), and two-wheelers appear in ' + pc(a.category[0].pct) + ' of accident reports. ' + (a.category[0].pct > tw ? 'Two-wheelers are over-represented relative to their use.' : 'Two-wheelers are not over-represented relative to their use.'), 'Exposure-adjusted comparison');
  return sortIns(L);
}

export function fmtClock(h) {
  if (!isFinite(h)) return 'n/a';
  let mins = Math.round(h * 60) % 1440; const hh = Math.floor(mins / 60), mm = mins % 60;
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}
function sortIns(L) { return L.sort((x, y) => y.priority - x.priority || (x.id < y.id ? -1 : 1)); }
