package in.gov.iaf.analytics;

import java.util.*;

/** Core statistical primitives. 1:1 port of mobile-app/src/engine/stats.js */
public final class Stats {
    private Stats() {}
    public static final double Z95 = 1.959964;

    public static double sum(double[] a) { double s = 0; for (double v : a) s += v; return s; }
    public static double mean(double[] a) { return a.length == 0 ? Double.NaN : sum(a) / a.length; }
    public static double variance(double[] a) {
        int n = a.length; if (n < 2) return Double.NaN;
        double m = mean(a), s = 0; for (double v : a) s += (v - m) * (v - m); return s / (n - 1);
    }
    public static double sd(double[] a) { return Math.sqrt(variance(a)); }
    public static double quantile(double[] a, double p) {
        if (a.length == 0) return Double.NaN;
        double[] s = a.clone(); Arrays.sort(s);
        double h = (s.length - 1) * p; int lo = (int) Math.floor(h), hi = (int) Math.ceil(h);
        return s[lo] + (h - lo) * (s[hi] - s[lo]);
    }
    public static double median(double[] a) { return quantile(a, 0.5); }
    public static double min(double[] a) { if (a.length == 0) return Double.NaN; double m = a[0]; for (double v : a) m = Math.min(m, v); return m; }
    public static double max(double[] a) { if (a.length == 0) return Double.NaN; double m = a[0]; for (double v : a) m = Math.max(m, v); return m; }

    public static double gammaln(double x) {
        double[] cof = {76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5};
        double y = x, tmp0 = x + 5.5; double tmp = tmp0 - (x + 0.5) * Math.log(tmp0); double ser = 1.000000000190015;
        for (int j = 0; j < 6; j++) { y += 1; ser += cof[j] / y; }
        return -tmp + Math.log(2.5066282746310005 * ser / x);
    }
    public static double gammp(double a, double x) {
        if (x <= 0) return 0;
        if (x < a + 1) {
            double ap = a, del = 1 / a, s = del;
            for (int n = 0; n < 500; n++) { ap += 1; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-14) break; }
            return s * Math.exp(-x + a * Math.log(x) - gammaln(a));
        }
        double b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
        for (int i = 1; i < 500; i++) {
            double an = -i * (i - a); b += 2;
            d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
            c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
            d = 1 / d; double del = d * c; h *= del;
            if (Math.abs(del - 1) < 1e-14) break;
        }
        return 1 - Math.exp(-x + a * Math.log(x) - gammaln(a)) * h;
    }
    private static double betacf(double a, double b, double x) {
        double qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
        if (Math.abs(d) < 1e-300) d = 1e-300; d = 1 / d; double h = d;
        for (int m = 1; m <= 300; m++) {
            int m2 = 2 * m;
            double aa = m * (b - m) * x / ((qam + m2) * (a + m2));
            d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
            c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
            d = 1 / d; h *= d * c;
            aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
            d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
            c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
            d = 1 / d; double del = d * c; h *= del;
            if (Math.abs(del - 1) < 1e-14) break;
        }
        return h;
    }
    public static double betai(double a, double b, double x) {
        if (x <= 0) return 0; if (x >= 1) return 1;
        double bt = Math.exp(gammaln(a + b) - gammaln(a) - gammaln(b) + a * Math.log(x) + b * Math.log(1 - x));
        if (x < (a + 1) / (a + b + 2)) return bt * betacf(a, b, x) / a;
        return 1 - bt * betacf(b, a, 1 - x) / b;
    }
    public static double erfc(double x) {
        double z = Math.abs(x), t = 1 / (1 + 0.5 * z);
        double r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
                t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
                t * (-0.82215223 + t * 0.17087277)))))))));
        return x >= 0 ? r : 2 - r;
    }
    public static double normTwoSidedP(double z) { return Math.min(1, erfc(Math.abs(z) / Math.sqrt(2))); }
    public static double chi2Sf(double x, double df) { if (!(x > 0)) return 1; return Math.max(0, 1 - gammp(df / 2, x / 2)); }
    public static double tTwoSidedP(double t, double df) { if (Double.isInfinite(t)) return 0; return betai(df / 2, 0.5, df / (df + t * t)); }
    public static double tCrit(double df) {
        if (df <= 0) return Double.NaN; double lo = 0, hi = 1000;
        for (int i = 0; i < 200; i++) { double mid = (lo + hi) / 2; if (tTwoSidedP(mid, df) > 0.05) lo = mid; else hi = mid; }
        return (lo + hi) / 2;
    }
    public static double logChoose(double n, double k) { return gammaln(n + 1) - gammaln(k + 1) - gammaln(n - k + 1); }
    public static double binomPmf(int k, int n, double p) {
        if (p <= 0) return k == 0 ? 1 : 0; if (p >= 1) return k == n ? 1 : 0;
        return Math.exp(logChoose(n, k) + k * Math.log(p) + (n - k) * Math.log(1 - p));
    }
    public static double binomTwoSidedHalf(int k, int n) {
        if (n == 0) return 1; int m = Math.min(k, n - k); double s = 0;
        for (int i = 0; i <= m; i++) s += binomPmf(i, n, 0.5);
        return Math.min(1, 2 * s);
    }
    public static double binomUpper(int k, int n, double p) { double s = 0; for (int i = k; i <= n; i++) s += binomPmf(i, n, p); return Math.min(1, s); }
    public static double poissonUpper(int k, double lambda) {
        if (k <= 0) return 1; double s = 0, term = Math.exp(-lambda);
        for (int i = 0; i < k; i++) { s += term; term *= lambda / (i + 1); }
        return Math.max(0, 1 - s);
    }
    public static double[] wilson(int k, int n) {
        if (n == 0) return new double[]{0, 0};
        double z = Z95, p = (double) k / n, z2 = z * z, den = 1 + z2 / n;
        double centre = (p + z2 / (2 * n)) / den;
        double half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4.0 * n * n))) / den;
        return new double[]{Math.max(0, centre - half), Math.min(1, centre + half)};
    }
    public static double[] meanCI(double[] a) {
        int n = a.length; if (n < 2) return new double[]{Double.NaN, Double.NaN};
        double m = mean(a), h = tCrit(n - 1) * sd(a) / Math.sqrt(n);
        return new double[]{m - h, m + h};
    }
    public static double[] rank(double[] a) {
        Integer[] idx = new Integer[a.length]; for (int i = 0; i < a.length; i++) idx[i] = i;
        Arrays.sort(idx, (x, y) -> a[x] != a[y] ? Double.compare(a[x], a[y]) : Integer.compare(x, y));
        double[] r = new double[a.length]; int i = 0;
        while (i < idx.length) {
            int j = i; while (j + 1 < idx.length && a[idx[j + 1]] == a[idx[i]]) j++;
            double avg = (i + j) / 2.0 + 1; for (int k = i; k <= j; k++) r[idx[k]] = avg; i = j + 1;
        }
        return r;
    }
    private static List<Integer> tieGroups(double[] a) {
        double[] s = a.clone(); Arrays.sort(s); List<Integer> g = new ArrayList<>(); int i = 0;
        while (i < s.length) { int j = i; while (j + 1 < s.length && s[j + 1] == s[i]) j++; g.add(j - i + 1); i = j + 1; }
        return g;
    }
    public static double pearson(double[] x, double[] y) {
        int n = x.length; if (n < 3) return Double.NaN;
        double mx = mean(x), my = mean(y), sxy = 0, sxx = 0, syy = 0;
        for (int i = 0; i < n; i++) { double dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
        if (sxx == 0 || syy == 0) return Double.NaN;
        return sxy / Math.sqrt(sxx * syy);
    }
    /** returns {rho, p, n} */
    public static double[] spearman(double[] x, double[] y) {
        int n = x.length; double r = pearson(rank(x), rank(y)); double p = Double.NaN;
        if (!Double.isNaN(r) && n > 2) { if (Math.abs(r) >= 1) p = 0; else p = tTwoSidedP(r * Math.sqrt((n - 2) / (1 - r * r)), n - 2); }
        return new double[]{r, p, n};
    }
    private static double sign(double v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }

    /** Wilcoxon signed-rank on (y - x). */
    public static Map<String, Double> wilcoxon(double[] x, double[] y) {
        List<Double> dl = new ArrayList<>();
        for (int i = 0; i < x.length; i++) { double v = y[i] - x[i]; if (v != 0) dl.add(v); }
        int n = dl.size(); Map<String, Double> res = new LinkedHashMap<>();
        double wPlus = 0, wMinus = 0, z = 0, p = 1, r = 0; int pos = 0, neg = 0;
        if (n > 0) {
            double[] abs = new double[n]; for (int i = 0; i < n; i++) abs[i] = Math.abs(dl.get(i));
            double[] rk = rank(abs);
            for (int i = 0; i < n; i++) { if (dl.get(i) > 0) { wPlus += rk[i]; pos++; } else { wMinus += rk[i]; neg++; } }
            double mu = n * (n + 1) / 4.0, varW = n * (n + 1) * (2.0 * n + 1) / 24.0;
            for (int t : tieGroups(abs)) varW -= ((double) t * t * t - t) / 48.0;
            if (varW > 0) {
                double diff = wPlus - mu;
                z = (diff == 0 ? 0 : (Math.abs(diff) - 0.5) * sign(diff)) / Math.sqrt(varW);
                p = normTwoSidedP(z); r = Math.abs(z) / Math.sqrt(x.length);
            }
        }
        res.put("n", (double) n); res.put("z", z); res.put("p", p); res.put("r", r);
        res.put("pos", (double) pos); res.put("neg", (double) neg); res.put("wPlus", wPlus); res.put("wMinus", wMinus);
        res.put("signP", n == 0 ? 1 : binomTwoSidedHalf(pos, n));
        return res;
    }
    /** {u, z, p, r} */
    public static double[] mannWhitney(double[] a, double[] b) {
        int n1 = a.length, n2 = b.length; if (n1 == 0 || n2 == 0) return new double[]{Double.NaN, 0, 1, 0};
        double[] all = new double[n1 + n2]; System.arraycopy(a, 0, all, 0, n1); System.arraycopy(b, 0, all, n1, n2);
        double[] rk = rank(all); double r1 = 0; for (int i = 0; i < n1; i++) r1 += rk[i];
        double u1 = r1 - n1 * (n1 + 1) / 2.0, u = Math.min(u1, (double) n1 * n2 - u1);
        int N = n1 + n2; double tc = 0; for (int t : tieGroups(all)) tc += (double) t * t * t - t;
        double varU = n1 * (double) n2 / 12.0 * ((N + 1) - tc / ((double) N * (N - 1)));
        double z = 0, p = 1;
        if (varU > 0) { double diff = u1 - n1 * (double) n2 / 2; z = (diff == 0 ? 0 : (Math.abs(diff) - 0.5) * sign(diff)) / Math.sqrt(varU); p = normTwoSidedP(z); }
        return new double[]{u, z, p, Math.abs(z) / Math.sqrt(N)};
    }
    /** {h, df, p, epsilon2} */
    public static double[] kruskalWallis(List<double[]> groups) {
        List<double[]> g = new ArrayList<>(); for (double[] x : groups) if (x.length > 0) g.add(x);
        int k = g.size(); int N = 0; for (double[] x : g) N += x.length;
        if (k < 2 || N < 3) return new double[]{Double.NaN, k - 1, 1, Double.NaN};
        double[] all = new double[N]; int pos = 0; for (double[] x : g) { System.arraycopy(x, 0, all, pos, x.length); pos += x.length; }
        double[] rk = rank(all); pos = 0; double h = 0;
        for (double[] grp : g) { double rs = 0; for (int i = 0; i < grp.length; i++) rs += rk[pos + i]; pos += grp.length; h += rs * rs / grp.length; }
        h = 12.0 / ((double) N * (N + 1)) * h - 3.0 * (N + 1);
        double tc = 0; for (int t : tieGroups(all)) tc += (double) t * t * t - t;
        double C = 1 - tc / ((double) N * N * N - N); if (C > 0) h /= C;
        return new double[]{h, k - 1, chi2Sf(h, k - 1), h / (N - 1)};
    }
    public static Map<String, Object> chiSquareIndependence(int[][] t) {
        int r = t.length, c = t[0].length; double[] rs = new double[r], cs = new double[c]; double N = 0;
        for (int i = 0; i < r; i++) for (int j = 0; j < c; j++) { rs[i] += t[i][j]; cs[j] += t[i][j]; N += t[i][j]; }
        int ru = 0, cu = 0; for (double v : rs) if (v > 0) ru++; for (double v : cs) if (v > 0) cu++;
        double chi2 = 0; int low = 0, cells = 0;
        for (int i = 0; i < r; i++) for (int j = 0; j < c; j++) {
            if (rs[i] == 0 || cs[j] == 0) continue;
            double e = rs[i] * cs[j] / N; cells++; if (e < 5) low++;
            chi2 += (t[i][j] - e) * (t[i][j] - e) / e;
        }
        int df = (ru - 1) * (cu - 1); int m = Math.min(ru, cu) - 1;
        double v = N > 0 && m > 0 ? Math.sqrt(chi2 / (N * m)) : Double.NaN;
        return Json.m("chi2", chi2, "df", (double) df, "p", df > 0 ? chi2Sf(chi2, df) : 1.0, "cramersV", v, "N", N, "lowExpectedPct", cells > 0 ? (double) low / cells : 0.0);
    }
    public static Map<String, Object> chiSquareGOF(double[] counts) {
        double N = sum(counts); int k = counts.length;
        if (N == 0 || k < 2) return Json.m("chi2", 0.0, "df", (double) (k - 1), "p", 1.0);
        double e = N / k, chi2 = 0; for (double o : counts) chi2 += (o - e) * (o - e) / e;
        return Json.m("chi2", chi2, "df", (double) (k - 1), "p", chi2Sf(chi2, k - 1));
    }
    public static double fisherExact(int a, int b, int c, int d) {
        int r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
        double p0 = fl(a, r1, r2, c1, n), p = 0;
        int lo = Math.max(0, c1 - r2), hi = Math.min(r1, c1);
        for (int x = lo; x <= hi; x++) { double v = fl(x, r1, r2, c1, n); if (v <= p0 + 1e-7) p += Math.exp(v); }
        return Math.min(1, p);
    }
    private static double fl(int x, int r1, int r2, int c1, int n) { return logChoose(r1, x) + logChoose(r2, c1 - x) - logChoose(n, c1); }
    public static Map<String, Object> relativeRisk(int a, int b, int c, int d) {
        double A = a, B = b, C = c, D = d;
        if (a == 0 || b == 0 || c == 0 || d == 0) { A += 0.5; B += 0.5; C += 0.5; D += 0.5; }
        double r1 = A / (A + B), r2 = C / (C + D), rr = r1 / r2;
        double se = Math.sqrt(1 / A - 1 / (A + B) + 1 / C - 1 / (C + D));
        return Json.m("rr", rr, "lo", Math.exp(Math.log(rr) - Z95 * se), "hi", Math.exp(Math.log(rr) + Z95 * se),
                "riskExposed", (double) a / Math.max(1, a + b), "riskUnexposed", (double) c / Math.max(1, c + d));
    }
    /** returns alpha, ifDeleted[], itemTotal[] */
    public static Object[] cronbach(double[][] m) {
        int n = m.length; if (n < 3 || m[0].length < 2) return new Object[]{Double.NaN, null, null};
        int k = m[0].length; List<Integer> all = new ArrayList<>(); for (int j = 0; j < k; j++) all.add(j);
        double alpha = alphaOf(m, all); double[] del = new double[k], it = new double[k];
        for (int j = 0; j < k; j++) {
            List<Integer> rest = new ArrayList<>(all); rest.remove(Integer.valueOf(j));
            del[j] = alphaOf(m, rest);
            double[] col = new double[n], rt = new double[n];
            for (int i = 0; i < n; i++) { col[i] = m[i][j]; double s = 0; for (int q : rest) s += m[i][q]; rt[i] = s; }
            it[j] = pearson(col, rt);
        }
        return new Object[]{alpha, del, it};
    }
    private static double alphaOf(double[][] m, List<Integer> cols) {
        int kk = cols.size(), n = m.length; double sv = 0;
        for (int j : cols) { double[] c = new double[n]; for (int i = 0; i < n; i++) c[i] = m[i][j]; sv += variance(c); }
        double[] tot = new double[n]; for (int i = 0; i < n; i++) { double s = 0; for (int j : cols) s += m[i][j]; tot[i] = s; }
        double tv = variance(tot); if (!(tv > 0)) return Double.NaN;
        return kk / (kk - 1.0) * (1 - sv / tv);
    }
    public static double consensus(int[] dist) {
        double n = 0; for (int v : dist) n += v; if (n == 0) return Double.NaN;
        double mu = 0; for (int i = 0; i < dist.length; i++) mu += (1 + i) * dist[i] / n;
        double s = 0;
        for (int i = 0; i < dist.length; i++) { if (dist[i] == 0) continue; double p = dist[i] / n; s += p * (Math.log(1 - Math.abs(1 + i - mu) / 4.0) / Math.log(2)); }
        return 1 + s;
    }
    public static double evenness(double[] counts) {
        double n = sum(counts); int k = counts.length; if (n == 0 || k < 2) return Double.NaN;
        double h = 0; for (double c : counts) if (c > 0) { double p = c / n; h -= p * Math.log(p); }
        return h / Math.log(k);
    }
    public static double[] benjaminiHochberg(double[] ps) {
        int m = ps.length; Integer[] idx = new Integer[m]; for (int i = 0; i < m; i++) idx[i] = i;
        Arrays.sort(idx, (a, b) -> Double.compare(ps[a], ps[b]));
        double[] q = new double[m]; double prev = 1;
        for (int r = m - 1; r >= 0; r--) { double v = Math.min(prev, ps[idx[r]] * m / (r + 1)); q[idx[r]] = v; prev = v; }
        return q;
    }
    /** {slope, intercept, r2, p} */
    public static double[] linreg(double[] x, double[] y) {
        int n = x.length; if (n < 3) return new double[]{Double.NaN, Double.NaN, Double.NaN, Double.NaN};
        double mx = mean(x), my = mean(y), sxx = 0, sxy = 0, syy = 0;
        for (int i = 0; i < n; i++) { sxx += (x[i] - mx) * (x[i] - mx); sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) * (y[i] - my); }
        if (sxx == 0) return new double[]{Double.NaN, Double.NaN, Double.NaN, Double.NaN};
        double b = sxy / sxx, a = my - b * mx, sse = Math.max(0, syy - b * sxy);
        double se = Math.sqrt(sse / (n - 2) / sxx);
        double t = se > 0 ? b / se : (b == 0 ? 0 : Double.POSITIVE_INFINITY);
        return new double[]{b, a, syy > 0 ? 1 - sse / syy : Double.NaN, tTwoSidedP(t, n - 2)};
    }
    public static Map<String, Object> circularHours(double[] hours) {
        int n = hours.length;
        if (n == 0) return Json.m("n", 0.0, "meanHour", Double.NaN, "R", Double.NaN, "z", Double.NaN, "p", Double.NaN);
        double C = 0, S = 0;
        for (double h : hours) { double t = h / 24 * 2 * Math.PI; C += Math.cos(t); S += Math.sin(t); }
        // cos^2 + sin^2 can round to just above 1, so R is capped at 1 (otherwise log(R) > 0 and the SD becomes NaN)
        double R = Math.min(1.0, Math.sqrt(C * C + S * S) / n); double ang = Math.atan2(S, C); if (ang < 0) ang += 2 * Math.PI;
        double z = n * R * R;
        double p = Math.exp(-z) * (1 + (2 * z - z * z) / (4.0 * n) - (24 * z - 132 * z * z + 76 * z * z * z - 9 * z * z * z * z) / (288.0 * n * n));
        p = Math.min(1, Math.max(0, p));
        return Json.m("n", (double) n, "meanHour", R < 1e-9 ? Double.NaN : ang / (2 * Math.PI) * 24, "R", R, "z", z, "p", p,
                "circularSdHours", R > 0 ? (R > 1 - 1e-12 ? 0.0 : Math.sqrt(-2 * Math.log(R)) / (2 * Math.PI) * 24) : Double.NaN); // R ~ 1: SD 0
    }
}
