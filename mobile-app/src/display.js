// Presentation filter applied to engine results (on-device JS or server Java) before they reach the screens.
// The engines still compute everything (they must stay line-for-line in parity); this decides what is shown.
//
// Hidden on purpose:
//  - Road Safety: Personal Risk Index (and everything derived from it), severity-weighted harm (EPDO),
//    the Spearman correlation matrix of Q6 factors, and the hypothesis-test battery.
//  - Mental Health / Inadvertent Firing: the composite 0-100 indices (Distress, Support gap, Equipment risk,
//    Unsafe practice) and everything derived from them. Only figures read directly from the answers are shown.

// "1 report", "2 reports"; "1 person", "3 people"
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const ROAD_HIDDEN = {
  's-risk': 1, 's-exp': 1, 's-age': 1, 's-rank': 1, // risk index and its group comparisons
  's-q6-pair': 1, // Spearman correlation pairs
  'a-conc': 1, // concentration of severity-weighted harm
};
const GENERIC_INDEX_INSIGHT = /-ix(d|l|dr)?-/; // index level, index by group, ordinal links, drivers

const byPriority = (x, y) => (y.priority - x.priority) || (x.id < y.id ? -1 : (x.id > y.id ? 1 : 0));

function roadInsight(i) {
  if (ROAD_HIDDEN[i.id]) return null;
  if (i.id === 'a-total') {
    const cut = i.body.indexOf(' The severity-weighted harm score');
    return Object.assign({}, i, { body: cut >= 0 ? i.body.slice(0, cut) : i.body, evidence: '' });
  }
  return i;
}
const genericInsight = i => GENERIC_INDEX_INSIGHT.test(i.id) ? null : i;

const cache = new WeakMap();
export function present(res, module) {
  if (!res || !res.insights) return res;
  if (cache.has(res)) return cache.get(res);
  const keep = module === 'road' ? roadInsight : genericInsight;
  const clean = list => (list || []).map(keep).filter(Boolean);
  const I = res.insights;
  const out = Object.assign({}, res, { insights: {} });
  ['survey', 'accident', 'incident', 'cross'].forEach(k => { if (I[k]) out.insights[k] = clean(I[k]); });
  const all = ['cross', 'survey', 'accident', 'incident'].reduce((acc, k) => acc.concat(out.insights[k] || []), []).sort(byPriority);
  out.insights.top = all.slice(0, 6);
  // road hotspots were ranked by severity-weighted harm; rank them by report count instead
  if (module === 'road' && res.accident && Array.isArray(res.accident.hotspots)) {
    const hs = res.accident.hotspots.slice().sort((x, y) => (y.count - x.count) || (y.critical - x.critical) || String(y.latest).localeCompare(String(x.latest)));
    out.accident = Object.assign({}, res.accident, { hotspots: hs });
  }
  cache.set(res, out);
  return out;
}
