// ============================================================================
// IAF Road-Safety Statistical Engine: core math primitives (JavaScript)
// Pure, deterministic, dependency-free. Mirrored 1:1 in Java
// (analytics-java/.../Stats.java) so that on-device and server results match.
// No AI / ML: classical descriptive and inferential statistics only.
// ============================================================================

export function round(x, d = 3) {
  if (x === null || x === undefined || !isFinite(x)) return null;
  const f = Math.pow(10, d);
  return Math.round(x * f) / f;
}

export function sum(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }
export function mean(a) { return a.length ? sum(a) / a.length : NaN; }

export function variance(a) {
  const n = a.length; if (n < 2) return NaN;
  const m = mean(a); let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - m) * (a[i] - m);
  return s / (n - 1);
}
export function sd(a) { return Math.sqrt(variance(a)); }

// Hyndman-Fan type 7 quantile (same as Excel QUANTILE.INC / R default)
export function quantile(a, p) {
  if (!a.length) return NaN;
  const s = a.slice().sort((x, y) => x - y);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h), hi = Math.ceil(h);
  return s[lo] + (h - lo) * (s[hi] - s[lo]);
}
export function median(a) { return quantile(a, 0.5); }

// ---------------- special functions ----------------
export function gammaln(x) {
  const cof = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x; const tmp0 = x + 5.5;
  const tmp = tmp0 - (x + 0.5) * Math.log(tmp0);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) { y += 1; ser += cof[j] / y; }
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

// Regularized lower incomplete gamma P(a, x)
export function gammp(a, x) {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a, del = 1 / a, s = del;
    for (let n = 0; n < 500; n++) { ap += 1; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-14) break; }
    return s * Math.exp(-x + a * Math.log(x) - gammaln(a));
  }
  let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - gammaln(a)) * h;
}

function betacf(a, b, x) {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < 1e-300) d = 1e-300;
  d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}
// Regularized incomplete beta I_x(a, b)
export function betai(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(gammaln(a + b) - gammaln(a) - gammaln(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return bt * betacf(a, b, x) / a;
  return 1 - bt * betacf(b, a, 1 - x) / b;
}

// Standard normal CDF via complementary error function (Numerical Recipes erfcc, |err| < 1.2e-7)
export function erfc(x) {
  const z = Math.abs(x); const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
    t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
export function normCdf(z) { return 0.5 * erfc(-z / Math.SQRT2); }
export function normTwoSidedP(z) { return Math.min(1, erfc(Math.abs(z) / Math.SQRT2)); }

export function chi2Sf(x, df) { if (!(x > 0)) return 1; return Math.max(0, 1 - gammp(df / 2, x / 2)); }
export function tTwoSidedP(t, df) { if (!isFinite(t)) return 0; return betai(df / 2, 0.5, df / (df + t * t)); }

// Inverse t (two-sided critical value) by bisection
export function tCrit(df, alpha = 0.05) {
  if (df <= 0) return NaN;
  let lo = 0, hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tTwoSidedP(mid, df) > alpha) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function logChoose(n, k) { return gammaln(n + 1) - gammaln(k + 1) - gammaln(n - k + 1); }
export function binomPmf(k, n, p) {
  if (p <= 0) return k === 0 ? 1 : 0; if (p >= 1) return k === n ? 1 : 0;
  return Math.exp(logChoose(n, k) + k * Math.log(p) + (n - k) * Math.log(1 - p));
}
// Exact two-sided binomial test (p = 0.5): sign test / McNemar exact
export function binomTwoSidedHalf(k, n) {
  if (n === 0) return 1;
  const m = Math.min(k, n - k); let s = 0;
  for (let i = 0; i <= m; i++) s += binomPmf(i, n, 0.5);
  return Math.min(1, 2 * s);
}
// P(X >= k) for X ~ Poisson(lambda)
export function poissonUpper(k, lambda) {
  if (k <= 0) return 1;
  let s = 0, term = Math.exp(-lambda);
  for (let i = 0; i < k; i++) { s += term; term *= lambda / (i + 1); }
  return Math.max(0, 1 - s);
}

// ---------------- intervals ----------------
export function wilson(k, n, z = 1.959964) {
  if (n === 0) return [0, 0];
  const p = k / n, z2 = z * z, den = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / den;
  const half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}
export function meanCI(a) {
  const n = a.length; if (n < 2) return [NaN, NaN];
  const m = mean(a), h = tCrit(n - 1) * sd(a) / Math.sqrt(n);
  return [m - h, m + h];
}

// ---------------- ranks & correlation ----------------
export function rank(a) {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const r = new Array(a.length);
  let i = 0;
  while (i < idx.length) {
    let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}
function tieGroups(a) { // sizes of tie groups
  const s = a.slice().sort((x, y) => x - y); const g = [];
  let i = 0; while (i < s.length) { let j = i; while (j + 1 < s.length && s[j + 1] === s[i]) j++; g.push(j - i + 1); i = j + 1; }
  return g;
}
export function pearson(x, y) {
  const n = x.length; if (n < 3) return NaN;
  const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  if (sxx === 0 || syy === 0) return NaN;
  return sxy / Math.sqrt(sxx * syy);
}
export function spearman(x, y) {
  const n = x.length; const r = pearson(rank(x), rank(y));
  let p = NaN;
  if (isFinite(r) && n > 2) {
    if (Math.abs(r) >= 1) p = 0;
    else p = tTwoSidedP(r * Math.sqrt((n - 2) / (1 - r * r)), n - 2);
  }
  return { rho: r, p, n };
}

// ---------------- hypothesis tests ----------------
// Wilcoxon signed-rank test (paired), normal approximation with tie + continuity correction.
export function wilcoxonSignedRank(x, y) {
  const d = [];
  for (let i = 0; i < x.length; i++) { const v = y[i] - x[i]; if (v !== 0) d.push(v); }
  const n = d.length;
  const res = { n, nTotal: x.length, wPlus: 0, wMinus: 0, z: 0, p: 1, r: 0, pos: 0, neg: 0, signP: 1 };
  if (n === 0) return res;
  const abs = d.map(Math.abs), rk = rank(abs);
  for (let i = 0; i < n; i++) { if (d[i] > 0) { res.wPlus += rk[i]; res.pos++; } else { res.wMinus += rk[i]; res.neg++; } }
  const mu = n * (n + 1) / 4;
  let varW = n * (n + 1) * (2 * n + 1) / 24;
  const tg = tieGroups(abs); for (const t of tg) varW -= (t * t * t - t) / 48;
  const W = Math.min(res.wPlus, res.wMinus);
  if (varW > 0) {
    const diff = res.wPlus - mu;
    const z = (diff === 0 ? 0 : (Math.abs(diff) - 0.5) * Math.sign(diff)) / Math.sqrt(varW);
    res.z = z; res.p = normTwoSidedP(z); res.r = Math.abs(z) / Math.sqrt(x.length);
  }
  res.W = W;
  res.signP = binomTwoSidedHalf(res.pos, n);
  return res;
}

// Mann-Whitney U (two independent groups), normal approx with tie correction
export function mannWhitney(a, b) {
  const n1 = a.length, n2 = b.length;
  if (n1 === 0 || n2 === 0) return { u: NaN, z: 0, p: 1, r: 0, n1, n2 };
  const all = a.concat(b), rk = rank(all);
  let r1 = 0; for (let i = 0; i < n1; i++) r1 += rk[i];
  const u1 = r1 - n1 * (n1 + 1) / 2, u = Math.min(u1, n1 * n2 - u1);
  const N = n1 + n2; let tc = 0; for (const t of tieGroups(all)) tc += t * t * t - t;
  const varU = n1 * n2 / 12 * ((N + 1) - tc / (N * (N - 1)));
  let z = 0, p = 1;
  if (varU > 0) { const diff = u1 - n1 * n2 / 2; z = (diff === 0 ? 0 : (Math.abs(diff) - 0.5) * Math.sign(diff)) / Math.sqrt(varU); p = normTwoSidedP(z); }
  return { u, u1, z, p, r: Math.abs(z) / Math.sqrt(N), n1, n2 };
}

// Kruskal-Wallis H with tie correction; epsilon-squared effect size
export function kruskalWallis(groups) {
  const g = groups.filter(x => x.length > 0);
  const k = g.length; const all = []; g.forEach(x => x.forEach(v => all.push(v)));
  const N = all.length;
  if (k < 2 || N < 3) return { h: NaN, df: k - 1, p: 1, epsilon2: NaN, k, N };
  const rk = rank(all); let pos = 0, h = 0;
  for (const grp of g) { let rs = 0; for (let i = 0; i < grp.length; i++) rs += rk[pos + i]; pos += grp.length; h += rs * rs / grp.length; }
  h = 12 / (N * (N + 1)) * h - 3 * (N + 1);
  let tc = 0; for (const t of tieGroups(all)) tc += t * t * t - t;
  const C = 1 - tc / (N * N * N - N); if (C > 0) h /= C;
  return { h, df: k - 1, p: chi2Sf(h, k - 1), epsilon2: h / (N - 1), k, N };
}

// Chi-square test of independence for an r x c table
export function chiSquareIndependence(table) {
  const r = table.length, c = table[0].length;
  const rs = table.map(row => sum(row)); const cs = [];
  for (let j = 0; j < c; j++) { let s = 0; for (let i = 0; i < r; i++) s += table[i][j]; cs.push(s); }
  const N = sum(rs);
  const rowsUsed = rs.filter(v => v > 0).length, colsUsed = cs.filter(v => v > 0).length;
  let chi2 = 0, lowCells = 0, cells = 0;
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) {
    if (rs[i] === 0 || cs[j] === 0) continue;
    const e = rs[i] * cs[j] / N; cells++; if (e < 5) lowCells++;
    chi2 += (table[i][j] - e) * (table[i][j] - e) / e;
  }
  const df = (rowsUsed - 1) * (colsUsed - 1);
  const m = Math.min(rowsUsed, colsUsed) - 1;
  const v = N > 0 && m > 0 ? Math.sqrt(chi2 / (N * m)) : NaN;
  return { chi2, df, p: df > 0 ? chi2Sf(chi2, df) : 1, cramersV: v, N, lowExpectedPct: cells ? lowCells / cells : 0 };
}
export function chiSquareGOF(counts) {
  const N = sum(counts), k = counts.length; if (N === 0 || k < 2) return { chi2: 0, df: k - 1, p: 1 };
  const e = N / k; let chi2 = 0; for (const o of counts) chi2 += (o - e) * (o - e) / e;
  return { chi2, df: k - 1, p: chi2Sf(chi2, k - 1) };
}
// Fisher exact (two-sided) for 2x2 [[a,b],[c,d]]
export function fisherExact(a, b, c, d) {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
  const lp = x => logChoose(r1, x) + logChoose(r2, c1 - x) - logChoose(n, c1);
  const p0 = lp(a); let p = 0;
  const lo = Math.max(0, c1 - r2), hi = Math.min(r1, c1);
  for (let x = lo; x <= hi; x++) { const v = lp(x); if (v <= p0 + 1e-7) p += Math.exp(v); }
  return Math.min(1, p);
}
// Relative risk with Katz log CI (Haldane +0.5 correction on zero cells)
export function relativeRisk(a, b, c, d) { // exposed: a events of a+b; unexposed: c of c+d
  let A = a, B = b, C = c, D = d;
  if (a === 0 || b === 0 || c === 0 || d === 0) { A += 0.5; B += 0.5; C += 0.5; D += 0.5; }
  const r1 = A / (A + B), r2 = C / (C + D), rr = r1 / r2;
  const se = Math.sqrt(1 / A - 1 / (A + B) + 1 / C - 1 / (C + D));
  return { rr, lo: Math.exp(Math.log(rr) - 1.959964 * se), hi: Math.exp(Math.log(rr) + 1.959964 * se), riskExposed: a / Math.max(1, a + b), riskUnexposed: c / Math.max(1, c + d) };
}

// Cronbach's alpha for respondents x items matrix; plus alpha-if-deleted & corrected item-total r
export function cronbach(matrix) {
  const n = matrix.length; if (n < 3) return { alpha: NaN, ifDeleted: [], itemTotal: [] };
  const k = matrix[0].length; if (k < 2) return { alpha: NaN, ifDeleted: [], itemTotal: [] };
  const col = j => matrix.map(r => r[j]);
  const alphaOf = cols => {
    const kk = cols.length; let sv = 0; for (const j of cols) sv += variance(col(j));
    const tot = matrix.map(r => { let s = 0; for (const j of cols) s += r[j]; return s; });
    const tv = variance(tot); if (!(tv > 0)) return NaN;
    return kk / (kk - 1) * (1 - sv / tv);
  };
  const all = []; for (let j = 0; j < k; j++) all.push(j);
  const alpha = alphaOf(all);
  const ifDeleted = [], itemTotal = [];
  for (let j = 0; j < k; j++) {
    const rest = all.filter(x => x !== j);
    ifDeleted.push(alphaOf(rest));
    const restTot = matrix.map(r => { let s = 0; for (const q of rest) s += r[q]; return s; });
    itemTotal.push(pearson(col(j), restTot));
  }
  return { alpha, ifDeleted, itemTotal };
}

// Tastle & Wierman (2007) consensus measure for ordinal Likert data, 0..1
export function consensus(dist, min = 1, max = 5) {
  const n = sum(dist); if (n === 0) return NaN;
  let mu = 0; for (let i = 0; i < dist.length; i++) mu += (min + i) * dist[i] / n;
  const dx = max - min; let s = 0;
  for (let i = 0; i < dist.length; i++) { if (dist[i] === 0) continue; const p = dist[i] / n; s += p * Math.log2(1 - Math.abs(min + i - mu) / dx); }
  return 1 + s;
}
// Normalised Shannon entropy (evenness) 0..1
export function evenness(counts) {
  const n = sum(counts), k = counts.length; if (n === 0 || k < 2) return NaN;
  let h = 0; for (const c of counts) if (c > 0) { const p = c / n; h -= p * Math.log(p); }
  return h / Math.log(k);
}

// Benjamini–Hochberg FDR adjustment (returns q-values in original order)
export function benjaminiHochberg(ps) {
  const m = ps.length; const idx = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const q = new Array(m); let prev = 1;
  for (let r = m - 1; r >= 0; r--) { const v = Math.min(prev, idx[r][0] * m / (r + 1)); q[idx[r][1]] = v; prev = v; }
  return q;
}

// OLS simple linear regression y = a + b x
export function linreg(x, y) {
  const n = x.length; if (n < 3) return { slope: NaN, intercept: NaN, r2: NaN, p: NaN, n };
  const mx = mean(x), my = mean(y); let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) ** 2; }
  if (sxx === 0) return { slope: NaN, intercept: NaN, r2: NaN, p: NaN, n };
  const b = sxy / sxx, a = my - b * mx; const sse = Math.max(0, syy - b * sxy);
  const se = Math.sqrt(sse / (n - 2) / sxx);
  const t = se > 0 ? b / se : (b === 0 ? 0 : Infinity);
  return { slope: b, intercept: a, r2: syy > 0 ? 1 - sse / syy : NaN, p: tTwoSidedP(t, n - 2), se, n };
}

// Circular statistics for time-of-day (hours 0..24): mean direction, resultant length, Rayleigh test
export function circularHours(hours) {
  const n = hours.length; if (n === 0) return { n, meanHour: NaN, R: NaN, z: NaN, p: NaN };
  let C = 0, S = 0;
  for (const h of hours) { const t = h / 24 * 2 * Math.PI; C += Math.cos(t); S += Math.sin(t); }
  // cos^2 + sin^2 can round to just above 1, so R is capped at 1 (otherwise log(R) > 0 and the SD becomes NaN)
  const R = Math.min(1, Math.sqrt(C * C + S * S) / n);
  let ang = Math.atan2(S, C); if (ang < 0) ang += 2 * Math.PI;
  const z = n * R * R;
  let p = Math.exp(-z) * (1 + (2 * z - z * z) / (4 * n) - (24 * z - 132 * z * z + 76 * z * z * z - 9 * z * z * z * z) / (288 * n * n));
  p = Math.min(1, Math.max(0, p));
  // R ~ 0: the times cancel out (e.g. 08:00 and 20:00), so there is no meaningful mean time
  return { n, meanHour: R < 1e-9 ? NaN : ang / (2 * Math.PI) * 24, R, z, p, circularSdHours: R > 0 ? (R > 1 - 1e-12 ? 0 : Math.sqrt(-2 * Math.log(R)) / (2 * Math.PI) * 24) : NaN }; // R ~ 1: all at one time, SD 0 (sqrt would amplify rounding)
}

export function countBy(values, keys) {
  const m = {}; keys.forEach(k => { m[k] = 0; });
  values.forEach(v => { if (v !== undefined && v !== null && v !== '') m[v] = (m[v] || 0) + 1; });
  return m;
}

export function fmtP(p) {
  if (p === null || p === undefined || !isFinite(p)) return 'p = n/a';
  if (p < 0.001) return 'p < 0.001';
  return 'p = ' + p.toFixed(3);
}
