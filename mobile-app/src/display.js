// Small helpers for showing figures on the screens (also used by the admin portal).

// "1 report", "2 reports"; "1 person", "3 people"
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// a number to d decimals, or 'n/a'
export function fx(x, d) {
  if (x === null || x === undefined || !isFinite(x)) return 'n/a';
  const f = Math.pow(10, d);
  return (Math.round(x * f) / f).toFixed(d);
}
// a share (0..1) as a whole percentage
export function pc(x) { return (x === null || x === undefined || !isFinite(x)) ? 'n/a' : Math.round(x * 100) + '%'; }
// incident reports at the serious end of the outcome scale (from `criticalFrom` in the module's schema)
export function seriousOf(incident, schema) {
  const from = schema.report.analytics.severity.criticalFrom;
  return ((incident && incident.severity) || []).slice(from).reduce((x, i) => x + i.count, 0);
}
