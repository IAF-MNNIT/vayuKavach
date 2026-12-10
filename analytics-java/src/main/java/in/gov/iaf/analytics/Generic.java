package in.gov.iaf.analytics;

import java.time.OffsetDateTime;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import static in.gov.iaf.analytics.Json.m;
import static in.gov.iaf.analytics.Insights.fx;
import static in.gov.iaf.analytics.Insights.pc;
import static in.gov.iaf.analytics.Insights.fp;
import static in.gov.iaf.analytics.Insights.sig;
import static in.gov.iaf.analytics.Insights.fmtClock;
import static in.gov.iaf.analytics.Insights.I;

/**
 * Generic, schema-driven analytics for the Mental Health and Inadvertent Firing modules.
 * 1:1 port of mobile-app/src/engine/generic.js (keep them in sync; parity is verified by fuzz tests).
 */
public final class Generic {
    private Generic() {}
    static final long DAY = 86400000L;
    static final Pattern LIKERT_STR = Pattern.compile("^\\s*[1-5]\\s*$");
    static final Pattern ISO_RE = Pattern.compile("^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2}):(\\d{2})(\\.\\d{1,3})?(Z|[+-](\\d{2}):(\\d{2}))$");
    static final int[] DIM = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};

    // ---------------- access helpers ----------------
    @SuppressWarnings("unchecked") static Map<String, Object> M(Object o) { return (Map<String, Object>) o; }
    @SuppressWarnings("unchecked") static List<Object> L(Object o) { return o instanceof List ? (List<Object>) o : new ArrayList<>(); }
    static String s(Map<String, Object> o, String k) { Object v = o.get(k); return v == null ? null : v.toString(); }
    static String or(String a, String b) { return a == null || a.isEmpty() ? b : a; }
    static double d(Map<String, Object> o, String k) { Object v = o.get(k); return v instanceof Number ? ((Number) v).doubleValue() : Double.NaN; }
    static boolean fin(double x) { return !Double.isNaN(x) && !Double.isInfinite(x); }
    static String catStr(Map<String, Object> r, String k) { Object v = r.get(k); return v instanceof String ? (String) v : null; }
    static Double num(Map<String, Object> r, String k) {
        Object x = r.get(k);
        if (x instanceof Number) { double v = ((Number) x).doubleValue(); return (fin(v) && v >= 1 && v <= 5 && Math.floor(v) == v) ? v : null; }
        if (x instanceof String && LIKERT_STR.matcher((String) x).matches()) return Double.parseDouble(((String) x).trim());
        return null;
    }
    /** strict ISO-8601 timestamp, else Long.MIN_VALUE (mirrors parseTs in generic.js) */
    static long parseTs(Object v) {
        if (!(v instanceof String)) return Long.MIN_VALUE;
        String str = (String) v; Matcher mt = ISO_RE.matcher(str); if (!mt.matches()) return Long.MIN_VALUE;
        int y = Integer.parseInt(mt.group(1)), mo = Integer.parseInt(mt.group(2)), dd = Integer.parseInt(mt.group(3));
        if (mo < 1 || mo > 12 || dd < 1 || Integer.parseInt(mt.group(4)) > 23 || Integer.parseInt(mt.group(5)) > 59 || Integer.parseInt(mt.group(6)) > 59) return Long.MIN_VALUE;
        boolean leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
        int dim = mo == 2 ? (leap ? 29 : 28) : DIM[mo - 1]; if (dd > dim) return Long.MIN_VALUE;
        if (mt.group(9) != null && (Integer.parseInt(mt.group(9)) > 18 || Integer.parseInt(mt.group(10)) > 59)) return Long.MIN_VALUE;
        try { return OffsetDateTime.parse(str).toInstant().toEpochMilli(); } catch (Exception e) { return Long.MIN_VALUE; }
    }
    static double posNum(Object x) { if (!(x instanceof Number)) return 0; double v = ((Number) x).doubleValue(); return fin(v) && v > 0 ? v : 0; }
    static int cmpDesc(double a, double b) { double x = fin(a) ? a : Double.NEGATIVE_INFINITY, y = fin(b) ? b : Double.NEGATIVE_INFINITY; return x == y ? 0 : (x < y ? 1 : -1); }
    static String fill(String t, String[][] pairs) { String r = t; for (String[] p : pairs) r = r.replace("{" + p[0] + "}", p[1]); return r; }
    static String lc(String x) { return x.toLowerCase(Locale.ROOT); }
    static double[] arr(List<Double> l) { double[] a = new double[l.size()]; for (int i = 0; i < a.length; i++) a[i] = l.get(i); return a; }
    static List<String> strs(Object o) { List<String> out = new ArrayList<>(); for (Object x : L(o)) out.add(x == null ? null : x.toString()); return out; }

    static List<Map<String, Object>> allQuestions(Map<String, Object> schema) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object sec : L(schema.get("sections"))) for (Object q : L(M(sec).get("questions"))) out.add(M(q));
        return out;
    }
    static List<Map<String, Object>> likertDefs(Map<String, Object> schema) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> q : allQuestions(schema)) {
            String type = s(q, "type");
            if ("likert".equals(type)) out.add(m("id", s(q, "id"), "qid", s(q, "id"), "text", s(q, "text"), "short", or(s(q, "short"), s(q, "text")),
                    "concernShort", or(s(q, "concernShort"), or(s(q, "short"), s(q, "text"))), "reverse", Boolean.TRUE.equals(q.get("reverse"))));
            if ("likertGroup".equals(type)) for (Object io : L(q.get("items"))) { Map<String, Object> it = M(io);
                out.add(m("id", s(it, "id"), "qid", s(q, "id"), "text", s(it, "text"), "short", or(s(it, "short"), s(it, "text")),
                        "concernShort", or(s(it, "concernShort"), or(s(it, "short"), s(it, "text"))), "reverse", Boolean.TRUE.equals(it.get("reverse")))); }
        }
        return out;
    }
    static double minCell(Map<String, Object> A) { Object v = A.get("minCell"); return v instanceof Number && ((Number) v).doubleValue() != 0 ? ((Number) v).doubleValue() : 0; }
    static int bandIndex(List<Object> bands, double v) { for (int i = 0; i < bands.size(); i++) if (v < d(M(bands.get(i)), "max")) return i; return bands.size() - 1; }

    static Map<String, Object> catBlock(List<Map<String, Object>> rows, Map<String, Object> q) {
        int n = rows.size(); List<Object> items = new ArrayList<>(); String id = s(q, "id");
        for (String o : strs(q.get("options"))) {
            int k = 0; for (Map<String, Object> r : rows) if (o != null && o.equals(catStr(r, id))) k++;
            double[] ci = Stats.wilson(k, n);
            items.add(m("label", o, "count", (double) k, "pct", n > 0 ? (double) k / n : 0.0, "ciLo", ci[0], "ciHi", ci[1]));
        }
        return m("id", id, "label", or(s(q, "short"), s(q, "text")), "n", (double) n, "items", items);
    }

    static Map<String, Object> likertStats(List<Map<String, Object>> rows, Map<String, Object> it) {
        String id = s(it, "id"); boolean rev = Boolean.TRUE.equals(it.get("reverse"));
        List<Double> al = new ArrayList<>(); for (Map<String, Object> r : rows) { Double v = num(r, id); if (v != null) al.add(v); }
        double[] a = arr(al); int n = a.length; int[] dist = new int[5]; for (double v : a) dist[(int) v - 1]++;
        int t2 = dist[3] + dist[4], b2 = dist[0] + dist[1], c = rev ? b2 : t2;
        double[] ci = Stats.meanCI(a), t2ci = Stats.wilson(t2, n), cci = Stats.wilson(c, n);
        double[] risk = new double[n]; for (int i = 0; i < n; i++) risk[i] = rev ? 6 - a[i] : a[i];
        Map<String, Object> o = m("id", id, "qid", s(it, "qid"), "label", s(it, "text"), "short", s(it, "short"), "concernShort", s(it, "concernShort"), "reverse", rev, "n", (double) n,
                "mean", Stats.mean(a), "sd", Stats.sd(a), "median", Stats.median(a), "q1", Stats.quantile(a, 0.25), "q3", Stats.quantile(a, 0.75), "ciLo", ci[0], "ciHi", ci[1]);
        o.put("t2b", n > 0 ? (double) t2 / n : 0.0); o.put("t2bLo", t2ci[0]); o.put("t2bHi", t2ci[1]); o.put("b2b", n > 0 ? (double) b2 / n : 0.0);
        o.put("netScore", n > 0 ? (double) (t2 - b2) / n : 0.0); o.put("concern", n > 0 ? (double) c / n : 0.0); o.put("concernLo", cci[0]); o.put("concernHi", cci[1]);
        o.put("riskMean", Stats.mean(risk)); o.put("dist", dist); o.put("consensus", Stats.consensus(dist)); o.put("alphaIfDeleted", null); o.put("itemTotal", null);
        return o;
    }

    static Map<String, Object> groupBlock(List<Map<String, Object>> rows, Map<String, Object> q, Map<String, Object> likert) {
        List<Map<String, Object>> defs = new ArrayList<>(); for (Object io : L(q.get("items"))) defs.add(M(io));
        List<double[]> mat = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            double[] row = new double[defs.size()]; boolean ok = true;
            for (int j = 0; j < defs.size(); j++) { Double v = num(r, s(defs.get(j), "id")); if (v == null) { ok = false; break; } row[j] = Boolean.TRUE.equals(defs.get(j).get("reverse")) ? 6 - v : v; }
            if (ok) mat.add(row);
        }
        Object[] cr = Stats.cronbach(mat.toArray(new double[0][]));
        double[] del = (double[]) cr[1], itt = (double[]) cr[2];
        for (int i = 0; i < defs.size(); i++) {
            Map<String, Object> st = M(likert.get(s(defs.get(i), "id")));
            st.put("alphaIfDeleted", del != null && i < del.length ? (Object) del[i] : null);
            st.put("itemTotal", itt != null && i < itt.length ? (Object) itt[i] : null);
        }
        List<Integer> idx = new ArrayList<>(); for (int i = 0; i < defs.size(); i++) idx.add(i);
        idx.sort((x, y) -> {
            Map<String, Object> a = M(likert.get(s(defs.get(x), "id"))), b = M(likert.get(s(defs.get(y), "id")));
            int c1 = cmpDesc(d(a, "riskMean"), d(b, "riskMean")); if (c1 != 0) return c1;
            int c2 = cmpDesc(d(a, "concern"), d(b, "concern")); if (c2 != 0) return c2;
            return x - y;
        });
        List<Object> ids = new ArrayList<>(), order = new ArrayList<>();
        for (Map<String, Object> dd : defs) ids.add(s(dd, "id"));
        for (int i : idx) order.add(s(defs.get(i), "id"));
        return m("id", s(q, "id"), "label", or(s(q, "short"), s(q, "text")), "text", s(q, "text"), "scale", s(q, "scale"), "noun", or(s(q, "noun"), "item"),
                "concernLabel", or(s(q, "concernLabel"), ""), "items", ids, "order", order, "alpha", cr[0], "nComplete", (double) mat.size());
    }

    static Map<String, Object> groupSummary(String label, double[] a, double minCell) {
        if (a.length > 0 && a.length < minCell) return m("label", label, "n", (double) a.length, "suppressed", true, "mean", Double.NaN, "median", Double.NaN, "q1", Double.NaN, "q3", Double.NaN, "min", Double.NaN, "max", Double.NaN);
        return m("label", label, "n", (double) a.length, "suppressed", false, "mean", Stats.mean(a), "median", Stats.median(a), "q1", Stats.quantile(a, 0.25), "q3", Stats.quantile(a, 0.75),
                "min", Stats.min(a), "max", Stats.max(a));
    }

    // complementary suppression (see generic.js secondarySuppress): the hidden remainder must be 0 or >= minCell
    static void secondarySuppress(List<Object> gs, double total, double minCell) {
        if (!(minCell > 0)) return;
        for (;;) {
            double vis = 0; for (Object o : gs) { Map<String, Object> g = M(o); if (!Boolean.TRUE.equals(g.get("suppressed"))) vis += d(g, "n"); }
            double hidden = total - vis;
            if (hidden == 0 || hidden >= minCell) return;
            int pick = -1;
            for (int i = 0; i < gs.size(); i++) { Map<String, Object> g = M(gs.get(i)); if (!Boolean.TRUE.equals(g.get("suppressed")) && d(g, "n") > 0 && (pick < 0 || d(g, "n") < d(M(gs.get(pick)), "n"))) pick = i; }
            if (pick < 0) return;
            Map<String, Object> g = M(gs.get(pick));
            gs.set(pick, m("label", g.get("label"), "n", g.get("n"), "suppressed", true, "mean", Double.NaN, "median", Double.NaN, "q1", Double.NaN, "q3", Double.NaN, "min", Double.NaN, "max", Double.NaN));
        }
    }

    static Map<String, Object> indexBlock(List<Map<String, Object>> rows, Map<String, Object> A, Map<String, Object> ix, Map<String, Map<String, Object>> Q) {
        List<Object> items = L(ix.get("items"));
        List<Map<String, Object>> recR = new ArrayList<>(); List<Double> recV = new ArrayList<>(); List<double[]> mat = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            double[] row = new double[items.size()]; boolean ok = true;
            for (int j = 0; j < items.size(); j++) { Map<String, Object> dd = M(items.get(j)); Double v = num(r, s(dd, "id")); if (v == null) { ok = false; break; } row[j] = Boolean.TRUE.equals(dd.get("reverse")) ? 6 - v : v; }
            if (!ok) continue;
            recR.add(r); recV.add((Stats.mean(row) - 1) / 4 * 100); mat.add(row);
        }
        double[] vals = arr(recV); int n = vals.length; String ixId = s(ix, "id");
        Map<String, Object> out = m("id", ixId, "label", s(ix, "label"), "short", s(ix, "short"), "higherMeans", s(ix, "higherMeans"), "n", (double) n);
        if (n == 0) return out;
        double[] ci = Stats.meanCI(vals);
        out.put("mean", Stats.mean(vals)); out.put("sd", Stats.sd(vals)); out.put("median", Stats.median(vals));
        out.put("q1", Stats.quantile(vals, 0.25)); out.put("q3", Stats.quantile(vals, 0.75)); out.put("ciLo", ci[0]); out.put("ciHi", ci[1]);
        out.put("alpha", Stats.cronbach(mat.toArray(new double[0][]))[0]);
        double[] sorted = vals.clone(); Arrays.sort(sorted); out.put("values", sorted);
        List<Object> bandDefs = L(ix.get("bands")); List<Map<String, Object>> bands = new ArrayList<>(); int[] cnt = new int[bandDefs.size()];
        for (double v : vals) cnt[bandIndex(bandDefs, v)]++;
        for (int i = 0; i < bandDefs.size(); i++) bands.add(m("label", s(M(bandDefs.get(i)), "label"), "tone", s(M(bandDefs.get(i)), "tone"), "count", (double) cnt[i], "pct", (double) cnt[i] / n));
        out.put("bands", new ArrayList<Object>(bands)); out.put("band", (double) bandIndex(bandDefs, Stats.mean(vals)));

        List<Object> byDemo = new ArrayList<>();
        for (String qid : strs(A.get("demographics"))) {
            Map<String, Object> q = Q.get(qid); if (q == null || !(q.get("options") instanceof List)) continue;
            List<String> opts = strs(q.get("options")); List<double[]> groups = new ArrayList<>(); List<Object> gs = new ArrayList<>();
            for (String o : opts) { List<Double> g = new ArrayList<>(); for (int i = 0; i < recR.size(); i++) if (o != null && o.equals(catStr(recR.get(i), qid))) g.add(recV.get(i)); groups.add(arr(g)); }
            double[] kw = Stats.kruskalWallis(groups);
            for (int i = 0; i < opts.size(); i++) gs.add(groupSummary(opts.get(i), groups.get(i), minCell(A)));
            secondarySuppress(gs, n, minCell(A));
            Map<String, Object> b = m("q", qid, "label", or(s(q, "short"), s(q, "text")), "groups", gs, "h", kw[0], "df", kw[1], "p", kw[2], "epsilon2", kw[3]);
            b.put("qValue", null); byDemo.add(b);
        }
        out.put("byDemo", byDemo);
        List<Object> links = new ArrayList<>();
        for (Object lo : L(A.get("ordinalLinks"))) {
            Map<String, Object> lk = M(lo); if (!ixId.equals(s(lk, "index"))) continue;
            Map<String, Object> q = Q.get(s(lk, "q")); if (q == null || !(q.get("options") instanceof List)) continue;
            List<String> opts = strs(q.get("options")); List<Double> x = new ArrayList<>(), y = new ArrayList<>();
            for (int i = 0; i < recR.size(); i++) { String sv = catStr(recR.get(i), s(lk, "q")); int oi = sv == null ? -1 : opts.indexOf(sv); if (oi >= 0) { x.add((double) oi); y.add(recV.get(i)); } }
            double[] sp = Stats.spearman(arr(x), arr(y));
            Map<String, Object> e = m("q", s(lk, "q"), "label", s(lk, "label"), "first", opts.get(0), "last", opts.get(opts.size() - 1), "rho", sp[0], "p", sp[1], "n", (double) x.size());
            e.put("qValue", null); links.add(e);
        }
        out.put("links", links);
        List<Object> drivers = new ArrayList<>();
        for (Object dobj : L(A.get("drivers"))) {
            Map<String, Object> D = M(dobj); if (!ixId.equals(s(D, "index"))) continue;
            Map<String, Object> q = Q.get(s(D, "q")); if (q == null || !(q.get("items") instanceof List)) continue;
            List<Object> qi = L(q.get("items")); List<Map<String, Object>> list = new ArrayList<>(); List<Integer> pos = new ArrayList<>();
            for (int i = 0; i < qi.size(); i++) {
                Map<String, Object> it = M(qi.get(i)); boolean rev = Boolean.TRUE.equals(it.get("reverse"));
                List<Double> x = new ArrayList<>(), y = new ArrayList<>();
                for (int k = 0; k < recR.size(); k++) { Double v = num(recR.get(k), s(it, "id")); if (v != null) { x.add(rev ? 6 - v : v); y.add(recV.get(k)); } }
                double[] sp = Stats.spearman(arr(x), arr(y));
                list.add(m("id", s(it, "id"), "short", or(s(it, "short"), s(it, "text")), "text", s(it, "text"), "group", or(s(q, "short"), s(q, "text")), "rho", sp[0], "p", sp[1], "n", (double) x.size()));
                pos.add(i);
            }
            List<Integer> ord = new ArrayList<>(); for (int i = 0; i < list.size(); i++) ord.add(i);
            ord.sort((a, b) -> { int c = cmpDesc(d(list.get(a), "rho"), d(list.get(b), "rho")); return c != 0 ? c : pos.get(a) - pos.get(b); });
            for (int i : ord) drivers.add(list.get(i));
        }
        out.put("drivers", drivers);
        return out;
    }

    static Map<String, Object> multiBlock(List<Map<String, Object>> rows, Map<String, Object> q) {
        String id = s(q, "id"); List<Map<String, Object>> resp = new ArrayList<>();
        for (Map<String, Object> r : rows) if (r.get(id) instanceof List && !((List<?>) r.get(id)).isEmpty()) resp.add(r);
        int n = resp.size(); List<String> opts = strs(q.get("options")); int[] counts = new int[opts.size()];
        for (int i = 0; i < opts.size(); i++) for (Map<String, Object> r : resp) if (((List<?>) r.get(id)).contains(opts.get(i))) counts[i]++;
        List<Object> items = new ArrayList<>();
        for (int i = 0; i < opts.size(); i++) { double[] ci = Stats.wilson(counts[i], n); items.add(m("label", opts.get(i), "count", (double) counts[i], "pct", n > 0 ? (double) counts[i] / n : 0.0, "ciLo", ci[0], "ciHi", ci[1])); }
        List<double[]> pairs = new ArrayList<>(); // {count, lift, i, j}
        for (int i = 0; i < opts.size(); i++) for (int j = i + 1; j < opts.size(); j++) {
            int c = 0; for (Map<String, Object> r : resp) { List<?> l = (List<?>) r.get(id); if (l.contains(opts.get(i)) && l.contains(opts.get(j))) c++; }
            if (c > 0) pairs.add(new double[]{c, (double) c * n / ((double) counts[i] * counts[j]), i, j});
        }
        pairs.sort((x, y) -> {
            if (y[0] != x[0]) return y[0] > x[0] ? 1 : -1;
            int c = cmpDesc(x[1], y[1]); if (c != 0) return c;
            if (x[2] != y[2]) return x[2] < y[2] ? -1 : 1;
            return x[3] < y[3] ? -1 : (x[3] > y[3] ? 1 : 0);
        });
        List<Object> top = new ArrayList<>();
        for (int i = 0; i < Math.min(5, pairs.size()); i++) { double[] p = pairs.get(i); top.add(m("a", opts.get((int) p[2]), "b", opts.get((int) p[3]), "count", p[0], "lift", p[1])); }
        Object ms = q.get("maxSelect");
        return m("id", id, "label", or(s(q, "short"), s(q, "text")), "n", (double) n, "maxSelect", ms instanceof Number ? ((Number) ms).doubleValue() : 0.0, "items", items, "pairs", top);
    }

    static List<Object> themeCode(List<String> texts, Object themes) {
        int n = texts.size(); List<Map<String, Object>> res = new ArrayList<>();
        for (Object to : L(themes)) {
            Map<String, Object> th = M(to); List<String> keys = strs(th.get("keys")); int count = 0;
            for (String t : texts) { boolean hit = false; for (String w : Text.tokens(t)) { for (String k : keys) if (w.startsWith(k)) { hit = true; break; } if (hit) break; } if (hit) count++; }
            if (count > 0) res.add(m("theme", s(th, "theme"), "count", (double) count, "pct", n > 0 ? (double) count / n : 0.0));
        }
        res.sort((a, b) -> { int c = Double.compare(d(b, "count"), d(a, "count")); return c != 0 ? c : s(a, "theme").compareTo(s(b, "theme")); });
        return new ArrayList<Object>(res);
    }

    /** {k, n}: answering respondents whose answer is in values */
    static Map<String, Object> shareOf(List<Map<String, Object>> rows, String id, List<Object> values, boolean likert) {
        int n = 0, k = 0;
        for (Map<String, Object> r : rows) {
            if (likert) {
                Double v = num(r, id); if (v == null) continue; n++;
                for (Object o : values) if (o instanceof Number && ((Number) o).doubleValue() == v) { k++; break; }
            } else {
                String sv = catStr(r, id); if (sv == null || sv.isEmpty()) continue; n++;
                if (values.contains(sv)) k++;
            }
        }
        return m("k", (double) k, "n", (double) n);
    }

    static List<Map<String, Object>> filterSurveyRows(Map<String, Object> schema, List<Map<String, Object>> all, String group, int days, long now) {
        Map<String, Object> A = schema.get("analytics") instanceof Map ? M(schema.get("analytics")) : new LinkedHashMap<>();
        String ff = s(A, "filterField"); List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : all) {
            if (ff != null && !ff.isEmpty() && group != null && !group.isEmpty() && !"all".equals(group) && !group.equals(catStr(r, ff))) continue;
            if (days > 0) { long t = parseTs(r.get("timestamp")); if (t != Long.MIN_VALUE && now - t > days * DAY) continue; }
            out.add(r);
        }
        return out;
    }
    static List<Map<String, Object>> filterIncidentRows(List<Map<String, Object>> all, int days, long now) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : all) { long t = parseTs(r.get("incidentAt")); if (t == Long.MIN_VALUE) continue; if (days > 0 && now - t > days * DAY) continue; out.add(r); }
        return out;
    }

    public static Map<String, Object> analyzeSurvey(Map<String, Object> schema, List<Map<String, Object>> all, String group, int days, long now) {
        Map<String, Object> A = schema.get("analytics") instanceof Map ? M(schema.get("analytics")) : new LinkedHashMap<>();
        List<Map<String, Object>> rows = filterSurveyRows(schema, all, group, days, now);
        int n = rows.size(); Map<String, Object> out = m("n", (double) n, "nTotal", (double) all.size());
        if (n == 0) return out;
        if (n < minCell(A)) { out.put("suppressed", true); out.put("minCell", A.get("minCell")); return out; }
        out.put("marginOfError", 1.959964 * Math.sqrt(0.25 / n));
        List<Map<String, Object>> QS = allQuestions(schema); Map<String, Map<String, Object>> Q = new HashMap<>(); for (Map<String, Object> q : QS) Q.put(s(q, "id"), q);
        Map<String, Object> categorical = new LinkedHashMap<>(), likert = new LinkedHashMap<>(), multi = new LinkedHashMap<>(), text = new LinkedHashMap<>(); List<Object> groups = new ArrayList<>();
        for (Map<String, Object> dd : likertDefs(schema)) likert.put(s(dd, "id"), likertStats(rows, dd));
        for (Map<String, Object> q : QS) {
            String type = s(q, "type");
            if ("single".equals(type) || "select".equals(type)) categorical.put(s(q, "id"), catBlock(rows, q));
            else if ("likertGroup".equals(type)) groups.add(groupBlock(rows, q, likert));
            else if ("multi".equals(type)) multi.put(s(q, "id"), multiBlock(rows, q));
            else if ("text".equals(type)) {
                List<String> texts = new ArrayList<>(); for (Map<String, Object> r : rows) { String sv = catStr(r, s(q, "id")); if (sv != null && !sv.trim().isEmpty()) texts.add(sv); }
                text.put(s(q, "id"), m("id", s(q, "id"), "n", (double) texts.size(), "themes", themeCode(texts, A.get("themes"))));
            }
        }
        out.put("categorical", categorical); out.put("likert", likert); out.put("groups", groups); out.put("multi", multi); out.put("text", text);
        List<Object> indices = new ArrayList<>(); for (Object ix : L(A.get("indices"))) indices.add(indexBlock(rows, A, M(ix), Q));
        out.put("indices", indices);
        List<String> names = new ArrayList<>(); List<Double> ps = new ArrayList<>(); List<Double> effs = new ArrayList<>(); List<Map<String, Object>> refs = new ArrayList<>();
        for (Object io : indices) {
            Map<String, Object> ix = M(io); if (d(ix, "n") == 0) continue;
            for (Object bo : L(ix.get("byDemo"))) { Map<String, Object> b = M(bo); names.add(s(ix, "short") + " by " + s(b, "label")); double p = d(b, "p"); ps.add(fin(p) ? p : 1); effs.add(d(b, "epsilon2")); refs.add(b); }
            for (Object lo : L(ix.get("links"))) { Map<String, Object> lk = M(lo); names.add(s(ix, "short") + " ~ " + s(lk, "label")); double p = d(lk, "p"); ps.add(fin(p) ? p : 1); effs.add(d(lk, "rho")); refs.add(lk); }
        }
        double[] q = Stats.benjaminiHochberg(arr(ps)); List<Object> tests = new ArrayList<>();
        for (int i = 0; i < names.size(); i++) { refs.get(i).put("qValue", q[i]); tests.add(m("name", names.get(i), "p", ps.get(i), "q", q[i], "effect", effs.get(i))); }
        out.put("tests", tests);
        return out;
    }

    public static Map<String, Object> analyzeIncidents(Map<String, Object> schema, List<Map<String, Object>> all, int days, long now) {
        Map<String, Object> R = M(schema.get("report")), A = M(R.get("analytics"));
        List<Map<String, Object>> rows = filterIncidentRows(all, days, now);
        int n = rows.size(); Map<String, Object> out = m("n", (double) n, "nTotal", (double) all.size());
        if (n == 0) return out;
        Map<String, Map<String, Object>> F = new HashMap<>(); for (Object fo : L(R.get("fields"))) F.put(s(M(fo), "id"), M(fo));
        Map<String, Object> sv = M(A.get("severity")); List<String> levels = strs(sv.get("levels")); List<Object> wts = L(sv.get("weights"));
        String sevField = s(sv, "field"); int injuryFrom = (int) d(sv, "injuryFrom"), criticalFrom = (int) d(sv, "criticalFrom");
        int[] sevIdx = new int[n]; for (int i = 0; i < n; i++) { String v = catStr(rows.get(i), sevField); sevIdx[i] = v == null ? -1 : levels.indexOf(v); }
        List<Object> sevOut = new ArrayList<>();
        for (int li = 0; li < levels.size(); li++) {
            int k = 0; for (int i = 0; i < n; i++) if (sevIdx[i] == li) k++; double[] ci = Stats.wilson(k, n);
            sevOut.add(m("label", levels.get(li), "count", (double) k, "pct", (double) k / n, "ciLo", ci[0], "ciHi", ci[1], "weight", ((Number) wts.get(li)).doubleValue()));
        }
        out.put("severity", sevOut);
        double[] w = new double[n]; for (int i = 0; i < n; i++) w[i] = ((Number) wts.get(sevIdx[i] >= 0 ? sevIdx[i] : 0)).doubleValue();
        out.put("harmTotal", Stats.sum(w)); out.put("harmMean", Stats.mean(w));
        int injured = 0, critical = 0; for (int i = 0; i < n; i++) { if (sevIdx[i] >= injuryFrom) injured++; if (sevIdx[i] >= criticalFrom) critical++; }
        double[] ici = Stats.wilson(injured, n);
        out.put("injured", (double) injured); out.put("critical", (double) critical); out.put("injuryRate", (double) injured / n); out.put("injuryLo", ici[0]); out.put("injuryHi", ici[1]);
        double[] cas = new double[n], rds = new double[n]; for (int i = 0; i < n; i++) { cas[i] = posNum(rows.get(i).get("casualties")); rds[i] = posNum(rows.get(i).get("rounds")); }
        out.put("casualties", Stats.sum(cas)); out.put("rounds", Stats.sum(rds));

        List<Object> breakdowns = new ArrayList<>();
        for (Object bo : L(A.get("breakdowns"))) {
            Map<String, Object> b = M(bo); String field = s(b, "field"); Map<String, Object> f = F.get(field);
            List<String> opts = f == null ? new ArrayList<>() : strs(f.get("options")); List<Object> items = new ArrayList<>();
            for (String op : opts) { int k = 0; for (Map<String, Object> r : rows) if (op != null && op.equals(catStr(r, field))) k++; double[] ci = Stats.wilson(k, n);
                items.add(m("label", op, "count", (double) k, "pct", (double) k / n, "ciLo", ci[0], "ciHi", ci[1])); }
            breakdowns.add(m("field", field, "label", s(b, "label"), "items", items));
        }
        out.put("breakdowns", breakdowns);

        out.put("risk", null);
        if (A.get("risk") instanceof Map) {
            Map<String, Object> rk = M(A.get("risk")); String field = s(rk, "field"), ex = s(rk, "exposed"), un = s(rk, "unexposed");
            int a = 0, b = 0, c = 0, dd = 0;
            for (int i = 0; i < n; i++) { String v = catStr(rows.get(i), field); boolean inj = sevIdx[i] >= injuryFrom;
                if (ex.equals(v)) { if (inj) a++; else b++; } else if (un.equals(v)) { if (inj) c++; else dd++; } }
            if (a + b > 0 && c + dd > 0) {
                Map<String, Object> risk = m("label", s(rk, "label"), "field", field, "a", (double) a, "b", (double) b, "c", (double) c, "d", (double) dd,
                        "nExposed", (double) (a + b), "nUnexposed", (double) (c + dd), "p", Stats.fisherExact(a, b, c, dd));
                risk.putAll(Stats.relativeRisk(a, b, c, dd)); out.put("risk", risk);
            }
        }

        // temporal (IST)
        double[][] parts = new double[n][]; long[] ts = new long[n];
        for (int i = 0; i < n; i++) { ts[i] = parseTs(rows.get(i).get("incidentAt")); parts[i] = AccidentAnalytics.istParts(ts[i]); }
        int[] byHour = new int[24], byPeriod = new int[4], byDow = new int[7]; double[] hours = new double[n];
        for (int i = 0; i < n; i++) { byHour[(int) Math.floor(parts[i][0])]++; byPeriod[(int) Math.floor(parts[i][0] / 6)]++; byDow[(int) parts[i][1]]++; hours[i] = parts[i][0]; }
        int best = -1, bestStart = 0;
        for (int h = 0; h < 24; h++) { int sm = byHour[h] + byHour[(h + 1) % 24] + byHour[(h + 2) % 24]; if (sm > best) { best = sm; bestStart = h; } }
        int dark = 0; for (double[] p : parts) if (p[0] < 6 || p[0] >= 19) dark++;
        out.put("temporal", m("byHour", byHour, "byPeriod", byPeriod, "byDow", byDow,
                "peakWindow", m("start", (double) bestStart, "end", (double) ((bestStart + 3) % 24), "count", (double) best, "share", (double) best / n),
                "circular", Stats.circularHours(hours), "darkHours", (double) dark, "darkShare", (double) dark / n, "darkExpectedShare", 11 / 24.0,
                "darkP", Stats.binomUpper(dark, n, 11 / 24.0)));

        // trend: last 6 IST months
        double nowMi = AccidentAnalytics.istParts(now)[2]; double[] mc = new double[6], xi = new double[6]; List<Object> labels = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            double mi = nowMi - (5 - i); xi[i] = i; int cnt = 0; for (double[] p : parts) if (p[2] == mi) cnt++; mc[i] = cnt;
            long ml = (long) mi; labels.add(Math.floorDiv(ml, 12) + "-" + String.format("%02d", Math.floorMod(ml, 12) + 1));
        }
        double[] reg = Stats.linreg(xi, mc);
        long[] times = ts.clone(); Arrays.sort(times);
        double[] gaps = new double[Math.max(0, n - 1)]; for (int i = 1; i < n; i++) gaps[i - 1] = (times[i] - times[i - 1]) / (double) DAY;
        long lastCrit = Long.MIN_VALUE; for (int i = 0; i < n; i++) if (sevIdx[i] >= criticalFrom) lastCrit = Math.max(lastCrit, ts[i]);
        int last30 = 0, prev30 = 0; for (int i = 0; i < n; i++) { long g = now - ts[i]; if (g <= 30 * DAY) last30++; else if (g <= 60 * DAY) prev30++; }
        out.put("trend", m("months", labels, "counts", mc, "slope", reg[0], "p", reg[3], "r2", reg[2],
                "meanGapDays", gaps.length > 0 ? (Object) Stats.mean(gaps) : null,
                "daysSinceLastCritical", lastCrit == Long.MIN_VALUE ? null : (Object) (double) Math.max(0L, Math.floorDiv(now - lastCrit, DAY)), // clamp: clocks ahead
                "daysSinceLast", (double) Math.max(0L, Math.floorDiv(now - times[n - 1], DAY)), "last30", (double) last30, "prev30", (double) prev30));

        // reporting quality
        List<Double> lags = new ArrayList<>(); int anon = 0, photo = 0;
        for (int i = 0; i < n; i++) {
            Map<String, Object> r = rows.get(i); long rp = parseTs(r.get("reportedAt"));
            if (rp != Long.MIN_VALUE) { double lg = (rp - ts[i]) / 3600000.0; if (lg >= 0) lags.add(lg); }
            if (Boolean.TRUE.equals(r.get("anonymous"))) anon++;
            if (hasPhoto(r)) photo++;
        }
        out.put("reporting", m("anonymousPct", (double) anon / n, "withPhotoPct", (double) photo / n, "medianLagHours", lags.isEmpty() ? null : (Object) Stats.median(arr(lags))));
        List<String> texts = new ArrayList<>(); for (Map<String, Object> r : rows) { String sd = catStr(r, "description"); if (sd != null && !sd.trim().isEmpty()) texts.add(sd); }
        out.put("themes", themeCode(texts, A.get("themes")));

        List<Integer> ord = new ArrayList<>(); for (int i = 0; i < n; i++) ord.add(i);
        ord.sort((x, y) -> Long.compare(ts[y], ts[x]));
        List<Object> recent = new ArrayList<>();
        for (int j = 0; j < Math.min(12, n); j++) {
            Map<String, Object> r = rows.get(ord.get(j)); Map<String, Object> fields = new LinkedHashMap<>();
            for (Object fo : L(R.get("fields"))) { String fid = s(M(fo), "id"); fields.put(fid, catStr(r, fid)); }
            boolean an = Boolean.TRUE.equals(r.get("anonymous")); String wn = catStr(r, "witnessName");
            recent.add(m("id", catStr(r, "id"), "incidentAt", catStr(r, "incidentAt"), "place", or(catStr(r, "place"), ""), "fields", fields, "anonymous", an,
                    "reporter", an ? "Anonymous reporter" : (wn == null || wn.isEmpty() ? "Reporter" : wn), "description", or(catStr(r, "description"), ""), "hasPhoto", hasPhoto(r)));
        }
        out.put("recent", recent);
        return out;
    }
    static boolean hasPhoto(Map<String, Object> r) { Object p = r.get("photo"); if (!(p instanceof Map)) return false; Object u = ((Map<?, ?>) p).get("uri"); return u instanceof String && !((String) u).isEmpty(); }

    // ============================ insights ============================
    static void mk(List<Map<String, Object>> L, String id, String scope, String tone, double pr, String title, String body, String ev) {
        L.add(m("id", id, "scope", scope, "tone", tone, "priority", pr, "title", title, "body", body, "evidence", ev == null ? "" : ev));
    }
    static String[][] vars(Object... kv) { String[][] r = new String[kv.length / 2][]; for (int i = 0; i < kv.length; i += 2) r[i / 2] = new String[]{(String) kv[i], (String) kv[i + 1]}; return r; }

    public static List<Map<String, Object>> surveyInsights(Map<String, Object> schema, Map<String, Object> s) {
        List<Map<String, Object>> Ls = new ArrayList<>(); String mod = s(M(schema.get("meta")), "module");
        Map<String, Object> A = schema.get("analytics") instanceof Map ? M(schema.get("analytics")) : new LinkedHashMap<>();
        if (s == null || d(s, "n") == 0) { mk(Ls, mod + "-s-empty", "survey", "info", 1, "No survey responses yet", "Submit the first questionnaire to unlock survey analytics.", ""); return Ls; }
        int n = (int) d(s, "n"); double minCell = A.get("minCell") instanceof Number && d(A, "minCell") != 0 ? d(A, "minCell") : 3;
        if (Boolean.TRUE.equals(s.get("suppressed"))) {
            mk(Ls, mod + "-s-suppressed", "survey", "info", 15, "Results hidden until " + I(d(s, "minCell")) + " responses",
                    "To protect anonymity, survey results are shown only once at least " + I(d(s, "minCell")) + " responses match the current filters (currently " + n + ").", "");
            return Ls;
        }
        if (n < 30) mk(Ls, mod + "-s-sample", "survey", "info", 20, "Small sample: treat results as directional",
                "Insights are based on " + n + " responses. Any percentage shown carries a margin of error of about ±" + Math.round(d(s, "marginOfError") * 100) + " points at 95% confidence.",
                "MoE = 1.96·√(0.25/n)");
        List<Object> defs = L(A.get("indices")), ixs = L(s.get("indices"));
        for (int k = 0; k < defs.size(); k++) {
            if (k >= ixs.size()) break;
            Map<String, Object> def = M(defs.get(k)), ix = M(ixs.get(k)); if (d(ix, "n") == 0) continue;
            Map<String, Object> band = M(L(def.get("bands")).get((int) d(ix, "band"))); List<Object> bands = L(ix.get("bands")); Map<String, Object> top = M(bands.get(bands.size() - 1));
            String tone = s(band, "tone"); double pr = "critical".equals(tone) ? 80 : "warning".equals(tone) ? 60 : 30;
            mk(Ls, mod + "-ix-" + s(ix, "id"), "survey", tone, pr, s(ix, "label") + ": " + fx(d(ix, "mean"), 0) + "/100 (" + s(band, "label") + ")",
                    "On a 0–100 scale where higher means " + s(ix, "higherMeans") + ", the average respondent scores " + fx(d(ix, "mean"), 1) + " [95% CI " + fx(d(ix, "ciLo"), 1) + "–" + fx(d(ix, "ciHi"), 1) + "]. " + pc(d(top, "pct")) + " of respondents fall in the " + s(top, "label") + " band.",
                    "mean " + fx(d(ix, "mean"), 1) + " · SD " + fx(d(ix, "sd"), 1) + " · n = " + I(d(ix, "n")) + " · Cronbach α = " + fx(d(ix, "alpha"), 2));
            Map<String, Object> bd = null;
            for (Object bo : L(ix.get("byDemo"))) { Map<String, Object> b = M(bo); if (d(b, "qValue") < 0.05 && (bd == null || d(b, "p") < d(bd, "p"))) bd = b; }
            if (bd != null) {
                Map<String, Object> best = null;
                for (Object go : L(bd.get("groups"))) { Map<String, Object> g = M(go); if (d(g, "n") >= minCell && !"Other".equals(s(g, "label")) && (best == null || d(g, "mean") > d(best, "mean"))) best = g; }
                if (best != null) mk(Ls, mod + "-ixd-" + s(ix, "id"), "survey", "warning", 70, s(ix, "short") + " is highest in the \"" + s(best, "label") + "\" group",
                        s(best, "label") + " average " + fx(d(best, "mean"), 1) + "/100 against " + fx(d(ix, "mean"), 1) + " overall (" + lc(s(bd, "label")) + "). The difference between groups is " + sig(d(bd, "p")) + " (Kruskal–Wallis " + fp(d(bd, "p")) + ", ε² = " + fx(d(bd, "epsilon2"), 2) + ").",
                        "H = " + fx(d(bd, "h"), 2) + ", df = " + I(d(bd, "df")) + ", q (BH) = " + fx(d(bd, "qValue"), 3));
            }
            for (Object lo : L(ix.get("links"))) {
                Map<String, Object> lk = M(lo); double rho = d(lk, "rho");
                if (!(d(lk, "p") < 0.05) || !fin(rho)) continue;
                boolean up = rho > 0;
                mk(Ls, mod + "-ixl-" + s(ix, "id") + "-" + s(lk, "q"), "survey", up ? "warning" : "info", 58, s(ix, "short") + (up ? " rises" : " falls") + " with " + s(lk, "label"),
                        "Moving from \"" + s(lk, "first") + "\" towards \"" + s(lk, "last") + "\", respondents report " + (up ? "higher" : "lower") + " " + lc(s(ix, "short")) + " scores (Spearman ρ = " + fx(rho, 2) + ", " + sig(d(lk, "p")) + ").",
                        "ρ = " + fx(rho, 2) + ", " + fp(d(lk, "p")) + ", n = " + I(d(lk, "n")));
            }
            List<Object> drv = L(ix.get("drivers"));
            Map<String, Object> d0 = drv.isEmpty() ? null : M(drv.get(0));
            if (d0 != null && fin(d(d0, "rho")) && d(d0, "rho") > 0 && d(d0, "p") < 0.05) {
                mk(Ls, mod + "-ixdr-" + s(ix, "id"), "survey", "warning", 65, "Strongest link with " + lc(s(ix, "short")) + ": " + s(d0, "short"),
                        "Of the " + lc(s(d0, "group")) + ", \"" + s(d0, "text") + "\" moves most closely with " + lc(s(ix, "short")) + " (Spearman ρ = " + fx(d(d0, "rho"), 2) + ", " + sig(d(d0, "p")) + "). Addressing it is likely to help most.",
                        "ρ = " + fx(d(d0, "rho"), 2) + ", " + fp(d(d0, "p")) + ", n = " + I(d(d0, "n")));
            }
        }
        Map<String, Object> likert = M(s.get("likert")), scales = M(schema.get("scales"));
        for (Object go : L(s.get("groups"))) {
            Map<String, Object> g = M(go); Object first = L(g.get("order")).isEmpty() ? null : L(g.get("order")).get(0);
            Map<String, Object> it = first == null ? null : M(likert.get(first.toString())); if (it == null || d(it, "n") == 0) continue;
            List<Object> pts = L(M(scales.get(s(g, "scale"))).get("points"));
            boolean rev = Boolean.TRUE.equals(it.get("reverse"));
            String how = rev ? "answer \"" + s(M(pts.get(0)), "label") + "\" or \"" + s(M(pts.get(1)), "label") + "\" to \"" + s(it, "label") + "\"" : "rate \"" + s(it, "label") + "\" as " + s(g, "concernLabel");
            mk(Ls, mod + "-g-" + s(g, "id"), "survey", d(it, "concern") >= 0.5 ? "warning" : "info", 55, "Top " + s(g, "noun") + ": " + s(it, "concernShort"),
                    pc(d(it, "concern")) + " of respondents " + how + " (mean " + fx(d(it, "mean"), 2) + " on the 1–5 scale).",
                    "concern " + pc(d(it, "concern")) + " [95% CI " + pc(d(it, "concernLo")) + "–" + pc(d(it, "concernHi")) + "] · n = " + I(d(it, "n")));
        }
        Map<String, Object> ac = s.get("alertCounts") instanceof Map ? M(s.get("alertCounts")) : null;
        for (Object ao : L(A.get("alerts"))) {
            Map<String, Object> al = M(ao); Map<String, Object> c = ac == null ? null : (ac.get(s(al, "id")) instanceof Map ? M(ac.get(s(al, "id"))) : null);
            if (c == null || d(c, "n") == 0) continue;
            int k = (int) d(c, "k"), cn = (int) d(c, "n"); double p = (double) k / cn; if (k == 0 || p < d(al, "minShare")) continue;
            double[] ci = Stats.wilson(k, cn);
            String[][] v = vars("p", pc(p), "k", String.valueOf(k), "n", String.valueOf(cn), "lo", pc(ci[0]), "hi", pc(ci[1]));
            mk(Ls, mod + "-al-" + s(al, "id"), "survey", s(al, "tone"), d(al, "priority"), fill(s(al, "title"), v), fill(s(al, "body"), v), pc(p) + " [95% CI " + pc(ci[0]) + "–" + pc(ci[1]) + "] · " + k + " of " + cn);
        }
        for (Map.Entry<String, Object> e : M(s.get("multi")).entrySet()) {
            Map<String, Object> mb = M(e.getValue()); if (d(mb, "n") == 0) continue;
            List<Object> items = L(mb.get("items")); List<Integer> ranked = new ArrayList<>();
            for (int i = 0; i < items.size(); i++) { Map<String, Object> x = M(items.get(i)); if (!"Other".equals(s(x, "label")) && d(x, "count") > 0) ranked.add(i); }
            ranked.sort((a, b) -> { double ca = d(M(items.get(a)), "count"), cb = d(M(items.get(b)), "count"); if (ca != cb) return cb > ca ? 1 : -1; return a - b; });
            if (ranked.isEmpty()) continue;
            Map<String, Object> t = M(items.get(ranked.get(0))), t2 = ranked.size() > 1 ? M(items.get(ranked.get(1))) : null;
            mk(Ls, mod + "-mu-" + e.getKey(), "survey", "info", 35, "Most backed: " + s(t, "label"),
                    pc(d(t, "pct")) + " of respondents chose \"" + s(t, "label") + "\" among their top " + I(d(mb, "maxSelect")) + (t2 != null ? ", followed by \"" + s(t2, "label") + "\" (" + pc(d(t2, "pct")) + ")." : "."),
                    I(d(t, "count")) + " of " + I(d(mb, "n")) + " respondents");
        }
        for (Map.Entry<String, Object> e : M(s.get("text")).entrySet()) {
            Map<String, Object> tb = M(e.getValue()); List<Object> th = L(tb.get("themes"));
            if (d(tb, "n") < 3 || th.isEmpty() || d(M(th.get(0)), "count") < 2) continue;
            Map<String, Object> t0 = M(th.get(0));
            mk(Ls, mod + "-tx-" + e.getKey(), "survey", "info", 25, "Recurring theme: " + s(t0, "theme"), I(d(t0, "count")) + " of " + I(d(tb, "n")) + " written comments mention " + lc(s(t0, "theme")) + ".", "dictionary theme coding");
        }
        return Ls;
    }

    public static List<Map<String, Object>> incidentInsights(Map<String, Object> schema, Map<String, Object> a) {
        List<Map<String, Object>> Ls = new ArrayList<>(); String mod = s(M(schema.get("meta")), "module");
        Map<String, Object> A = M(M(schema.get("report")).get("analytics"));
        if (a == null || d(a, "n") == 0) { mk(Ls, mod + "-i-empty", "incident", "info", 1, "No incident reports yet", "Reported incidents will be analysed here as soon as they are filed.", ""); return Ls; }
        int n = (int) d(a, "n"); Map<String, Object> sv = M(A.get("severity")); List<String> levels = strs(sv.get("levels")); List<Object> wts = L(sv.get("weights"));
        int criticalFrom = (int) d(sv, "criticalFrom"); Map<String, Object> tr = M(a.get("trend"));
        int crit = (int) d(a, "critical");
        if (crit > 0) {
            String phrase = s(sv, "criticalPhrase"); if (phrase == null || phrase.isEmpty()) phrase = lc(String.join(" or ", levels.subList(criticalFrom, levels.size())));
            double dsl = d(tr, "daysSinceLastCritical");
            StringBuilder wl = new StringBuilder(); for (int i = 0; i < levels.size(); i++) { if (i > 0) wl.append(", "); wl.append(levels.get(i)).append(" ").append(I(((Number) wts.get(i)).doubleValue())); }
            mk(Ls, mod + "-i-critical", "incident", "critical", 90, crit + " serious or fatal incident" + (crit == 1 ? "" : "s"),
                    crit + " of " + n + " reports involved " + phrase + ". " + (Double.isNaN(dsl) ? "" : I(dsl) + " days since the most recent. ") + "People injured: " + fx(d(a, "casualties"), 0) + ".",
                    "harm score " + fx(d(a, "harmTotal"), 0) + " (weights " + wl + ")");
        }
        List<Object> bds = L(a.get("breakdowns"));
        for (Object to : L(A.get("top"))) {
            Map<String, Object> tp = M(to); Map<String, Object> b = null;
            for (Object bo : bds) if (s(tp, "field").equals(s(M(bo), "field"))) { b = M(bo); break; }
            if (b == null) continue;
            Map<String, Object> best = null; for (Object io : L(b.get("items"))) { Map<String, Object> it = M(io); if (best == null || d(it, "count") > d(best, "count")) best = it; }
            if (best == null || d(best, "count") < 2 || d(best, "pct") < d(tp, "minShare")) continue;
            String[][] v = vars("v", s(best, "label"), "p", pc(d(best, "pct")), "k", I(d(best, "count")), "n", String.valueOf(n));
            mk(Ls, mod + "-it-" + s(tp, "field"), "incident", s(tp, "tone"), d(tp, "priority"), fill(s(tp, "title"), v), fill(s(tp, "body"), v), pc(d(best, "pct")) + " [95% CI " + pc(d(best, "ciLo")) + "–" + pc(d(best, "ciHi")) + "]");
        }
        Map<String, Object> ac = a.get("alertCounts") instanceof Map ? M(a.get("alertCounts")) : null;
        for (Object ao : L(A.get("alerts"))) {
            Map<String, Object> al = M(ao); Map<String, Object> c = ac == null ? null : (ac.get(s(al, "id")) instanceof Map ? M(ac.get(s(al, "id"))) : null);
            if (c == null || d(c, "n") == 0) continue;
            int k = (int) d(c, "k"), cn = (int) d(c, "n"); double p = (double) k / cn; if (k == 0 || p < d(al, "minShare")) continue;
            double[] ci = Stats.wilson(k, cn);
            String[][] v = vars("p", pc(p), "k", String.valueOf(k), "n", String.valueOf(cn), "lo", pc(ci[0]), "hi", pc(ci[1]));
            mk(Ls, mod + "-ia-" + s(al, "id"), "incident", s(al, "tone"), d(al, "priority"), fill(s(al, "title"), v), fill(s(al, "body"), v), pc(p) + " [95% CI " + pc(ci[0]) + "–" + pc(ci[1]) + "] · " + k + " of " + cn);
        }
        Map<String, Object> t = M(a.get("temporal")), pw = M(t.get("peakWindow")), circ = M(t.get("circular"));
        if (n >= 5 && d(pw, "share") >= 0.4) {
            mk(Ls, mod + "-i-time", "incident", d(circ, "p") < 0.05 ? "warning" : "info", 45,
                    "Incidents cluster " + String.format("%02d", (long) d(pw, "start")) + ":00–" + String.format("%02d", (long) d(pw, "end")) + ":00",
                    pc(d(pw, "share")) + " of incidents fall in this 3-hour window. Circular mean time " + fmtClock(d(circ, "meanHour")) + " (Rayleigh " + fp(d(circ, "p")) + ").",
                    "R = " + fx(d(circ, "R"), 2) + ", n = " + n);
        }
        if (d(tr, "last30") > d(tr, "prev30") && d(tr, "last30") >= 2) {
            mk(Ls, mod + "-i-trend", "incident", "warning", 50, "Incidents rising", I(d(tr, "last30")) + " incidents in the last 30 days against " + I(d(tr, "prev30")) + " in the previous 30 days.", "monthly OLS slope " + fx(d(tr, "slope"), 2) + " (" + fp(d(tr, "p")) + ")");
        }
        Map<String, Object> rk = a.get("risk") instanceof Map ? M(a.get("risk")) : null;
        if (rk != null && d(rk, "p") < 0.05 && d(rk, "rr") > 1) {
            mk(Ls, mod + "-i-risk", "incident", "critical", 75, "Injury " + fx(d(rk, "rr"), 1) + "× more likely when " + s(rk, "label"),
                    pc(d(rk, "riskExposed")) + " of incidents where " + s(rk, "label") + " caused injury, against " + pc(d(rk, "riskUnexposed")) + " otherwise (Fisher exact " + fp(d(rk, "p")) + ").",
                    "RR " + fx(d(rk, "rr"), 2) + " [95% CI " + fx(d(rk, "lo"), 2) + "–" + fx(d(rk, "hi"), 2) + "] · " + I(d(rk, "nExposed")) + " vs " + I(d(rk, "nUnexposed")) + " incidents");
        }
        List<Object> th = L(a.get("themes"));
        if (!th.isEmpty() && d(M(th.get(0)), "count") >= 2) {
            Map<String, Object> t0 = M(th.get(0));
            mk(Ls, mod + "-i-theme", "incident", "info", 25, "Common in reports: " + s(t0, "theme"), I(d(t0, "count")) + " of " + n + " incident descriptions mention " + lc(s(t0, "theme")) + ".", "dictionary theme coding");
        }
        return Ls;
    }

    public static List<Map<String, Object>> crossInsights(Map<String, Object> schema, Map<String, Object> s, Map<String, Object> a) {
        List<Map<String, Object>> Ls = new ArrayList<>(); String mod = s(M(schema.get("meta")), "module");
        if (!(schema.get("report") instanceof Map) || s == null || d(s, "n") == 0 || Boolean.TRUE.equals(s.get("suppressed")) || a == null || d(a, "n") == 0) return Ls;
        Map<String, Object> A = M(M(schema.get("report")).get("analytics")); Map<String, Object> likert = M(s.get("likert"));
        Map<String, Object> cc = a.get("crossCounts") instanceof Map ? M(a.get("crossCounts")) : null;
        for (Object co : L(A.get("cross"))) {
            Map<String, Object> cr = M(co); Map<String, Object> it = likert.get(s(cr, "surveyItem")) instanceof Map ? M(likert.get(s(cr, "surveyItem"))) : null;
            Map<String, Object> c = cc == null ? null : (cc.get(s(cr, "id")) instanceof Map ? M(cc.get(s(cr, "id"))) : null);
            if (it == null || d(it, "n") == 0 || c == null || d(c, "n") == 0) continue;
            String[][] v = vars("c", pc(d(it, "concern")), "p", pc(d(c, "k") / d(c, "n")), "k", I(d(c, "k")), "n", I(d(c, "n")));
            mk(Ls, mod + "-x-" + s(cr, "id"), "cross", s(cr, "tone"), d(cr, "priority"), fill(s(cr, "title"), v), fill(s(cr, "body"), v), "survey n = " + I(d(s, "n")) + " · reports n = " + I(d(a, "n")));
        }
        return Ls;
    }

    static List<Map<String, Object>> sortIns(List<Map<String, Object>> L) {
        L.sort((x, y) -> { double c = d(y, "priority") - d(x, "priority"); if (c != 0) return c > 0 ? 1 : -1; return s(x, "id").compareTo(s(y, "id")); });
        return L;
    }

    public static Map<String, Object> analyzeModule(Map<String, Object> schema, List<Map<String, Object>> surveys, List<Map<String, Object>> reports, String group, int days, long now, String version) {
        String g = group == null || group.isEmpty() ? "all" : group;
        Map<String, Object> s = analyzeSurvey(schema, surveys, g, days, now);
        Map<String, Object> A = schema.get("analytics") instanceof Map ? M(schema.get("analytics")) : new LinkedHashMap<>();
        if (d(s, "n") > 0 && !Boolean.TRUE.equals(s.get("suppressed"))) {
            List<Map<String, Object>> rows = filterSurveyRows(schema, surveys, g, days, now); Set<String> lik = new HashSet<>();
            for (Map<String, Object> dd : likertDefs(schema)) lik.add(s(dd, "id"));
            Map<String, Object> ac = new LinkedHashMap<>();
            for (Object ao : L(A.get("alerts"))) { Map<String, Object> al = M(ao); ac.put(s(al, "id"), shareOf(rows, s(al, "q"), L(al.get("values")), lik.contains(s(al, "q")))); }
            s.put("alertCounts", ac);
        }
        Map<String, Object> a = null;
        if (schema.get("report") instanceof Map) {
            a = analyzeIncidents(schema, reports, days, now);
            if (d(a, "n") > 0) {
                List<Map<String, Object>> rows = filterIncidentRows(reports, days, now); Map<String, Object> RA = M(M(schema.get("report")).get("analytics"));
                Map<String, Object> ac = new LinkedHashMap<>(), cc = new LinkedHashMap<>();
                for (Object ao : L(RA.get("alerts"))) { Map<String, Object> al = M(ao); ac.put(s(al, "id"), shareOf(rows, s(al, "q"), L(al.get("values")), false)); }
                for (Object co : L(RA.get("cross"))) { Map<String, Object> cr = M(co); cc.put(s(cr, "id"), shareOf(rows, s(cr, "field"), L(cr.get("values")), false)); }
                a.put("alertCounts", ac); a.put("crossCounts", cc);
            }
        }
        List<Map<String, Object>> si = surveyInsights(schema, s), ai = a != null ? incidentInsights(schema, a) : new ArrayList<>(), xi = a != null ? crossInsights(schema, s, a) : new ArrayList<>();
        List<Map<String, Object>> all = new ArrayList<>(xi); all.addAll(si); all.addAll(ai); sortIns(all);
        return m("engine", "java", "version", version, "module", s(M(schema.get("meta")), "module"), "generatedAt", Engine.iso(now),
                "filters", m("group", g, "days", (double) days, "now", (double) now), "survey", s, "incident", a,
                "insights", m("survey", new ArrayList<Object>(si), "incident", new ArrayList<Object>(ai), "cross", new ArrayList<Object>(xi), "top", new ArrayList<Object>(all.subList(0, Math.min(6, all.size())))));
    }
}
