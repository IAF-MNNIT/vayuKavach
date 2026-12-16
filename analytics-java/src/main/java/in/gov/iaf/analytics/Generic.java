package in.gov.iaf.analytics;

import java.time.OffsetDateTime;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import static in.gov.iaf.analytics.Json.m;

/**
 * Schema-driven counts for the Mental Health and Inadvertent Firing modules: people per answer, and incident
 * reports per answer, where and when. 1:1 port of mobile-app/src/engine/generic.js (tests/parity.test.js compares the two).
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
    static List<String> strs(Object o) { List<String> out = new ArrayList<>(); for (Object x : L(o)) out.add(x == null ? null : x.toString()); return out; }
    static List<Map<String, Object>> allQuestions(Map<String, Object> schema) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object sec : L(schema.get("sections"))) for (Object q : L(M(sec).get("questions"))) out.add(M(q));
        return out;
    }
    static double minCell(Map<String, Object> A) { Object v = A.get("minCell"); return v instanceof Number && ((Number) v).doubleValue() != 0 ? ((Number) v).doubleValue() : 0; }

    static Map<String, Object> catBlock(List<Map<String, Object>> rows, Map<String, Object> q) {
        int n = rows.size(); List<Object> items = new ArrayList<>(); String id = s(q, "id");
        for (String o : strs(q.get("options"))) {
            int k = 0; for (Map<String, Object> r : rows) if (o != null && o.equals(catStr(r, id))) k++;
            items.add(m("label", o, "count", (double) k, "pct", n > 0 ? (double) k / n : 0.0));
        }
        return m("id", id, "label", or(s(q, "short"), s(q, "text")), "n", (double) n, "items", items);
    }

    /** one 1-5 statement: people per answer, and the share giving one of the two answers that mean concern */
    static Map<String, Object> likertBlock(List<Map<String, Object>> rows, Map<String, Object> q, Map<String, Object> it) {
        String id = s(it, "id"); boolean rev = Boolean.TRUE.equals(it.get("reverse"));
        int[] dist = new int[5]; for (Map<String, Object> r : rows) { Double v = num(r, id); if (v != null) dist[v.intValue() - 1]++; }
        int n = dist[0] + dist[1] + dist[2] + dist[3] + dist[4], c = rev ? dist[0] + dist[1] : dist[3] + dist[4];
        return m("id", id, "qid", s(q, "id"), "label", s(it, "text"), "short", or(s(it, "short"), s(it, "text")),
                "concernShort", or(s(it, "concernShort"), or(s(it, "short"), s(it, "text"))), "reverse", rev, "n", (double) n, "dist", dist, "concern", n > 0 ? (double) c / n : 0.0);
    }

    static Map<String, Object> multiBlock(List<Map<String, Object>> rows, Map<String, Object> q) {
        String id = s(q, "id"); List<Map<String, Object>> resp = new ArrayList<>();
        for (Map<String, Object> r : rows) if (r.get(id) instanceof List && !((List<?>) r.get(id)).isEmpty()) resp.add(r);
        int n = resp.size(); List<Object> items = new ArrayList<>();
        for (String o : strs(q.get("options"))) {
            int k = 0; for (Map<String, Object> r : resp) if (((List<?>) r.get(id)).contains(o)) k++;
            items.add(m("label", o, "count", (double) k, "pct", n > 0 ? (double) k / n : 0.0));
        }
        Object ms = q.get("maxSelect");
        return m("id", id, "label", or(s(q, "short"), s(q, "text")), "n", (double) n, "maxSelect", ms instanceof Number ? ((Number) ms).doubleValue() : 0.0, "items", items);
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
        // too few responses for the current filters: only their number is shown
        if (n < minCell(A)) { out.put("suppressed", true); out.put("minCell", A.get("minCell")); return out; }
        Map<String, Object> categorical = new LinkedHashMap<>(), likert = new LinkedHashMap<>(), multi = new LinkedHashMap<>(); List<Object> groups = new ArrayList<>();
        for (Map<String, Object> q : allQuestions(schema)) {
            String type = s(q, "type");
            if ("single".equals(type) || "select".equals(type)) categorical.put(s(q, "id"), catBlock(rows, q));
            else if ("likert".equals(type)) likert.put(s(q, "id"), likertBlock(rows, q, q));
            else if ("likertGroup".equals(type)) {
                List<Object> ids = new ArrayList<>();
                for (Object io : L(q.get("items"))) { Map<String, Object> it = M(io); likert.put(s(it, "id"), likertBlock(rows, q, it)); ids.add(s(it, "id")); }
                groups.add(m("id", s(q, "id"), "label", or(s(q, "short"), s(q, "text")), "text", s(q, "text"), "scale", s(q, "scale"), "noun", or(s(q, "noun"), "item"),
                        "concernLabel", or(s(q, "concernLabel"), ""), "items", ids));
            } else if ("multi".equals(type)) multi.put(s(q, "id"), multiBlock(rows, q));
        }
        out.put("categorical", categorical); out.put("likert", likert); out.put("groups", groups); out.put("multi", multi);
        return out;
    }

    public static Map<String, Object> analyzeIncidents(Map<String, Object> schema, List<Map<String, Object>> all, int days, long now) {
        Map<String, Object> R = M(schema.get("report")), A = M(R.get("analytics"));
        List<Map<String, Object>> rows = filterIncidentRows(all, days, now);
        int n = rows.size(); Map<String, Object> out = m("n", (double) n, "nTotal", (double) all.size());
        if (n == 0) return out;
        Map<String, Map<String, Object>> F = new HashMap<>(); for (Object fo : L(R.get("fields"))) F.put(s(M(fo), "id"), M(fo));
        Map<String, Object> sv = M(A.get("severity")); String sevField = s(sv, "field");
        List<Object> sevOut = new ArrayList<>();
        for (String lv : strs(sv.get("levels"))) { int k = 0; for (Map<String, Object> r : rows) if (lv != null && lv.equals(catStr(r, sevField))) k++; sevOut.add(m("label", lv, "count", (double) k, "pct", (double) k / n)); }
        out.put("severity", sevOut);
        double cas = 0, rounds = 0; for (Map<String, Object> r : rows) { cas += posNum(r.get("casualties")); rounds += posNum(r.get("rounds")); }
        out.put("casualties", cas); out.put("rounds", rounds);
        List<Object> breakdowns = new ArrayList<>();
        for (Object bo : L(A.get("breakdowns"))) {
            Map<String, Object> b = M(bo); String field = s(b, "field"); Map<String, Object> f = F.get(field); List<Object> items = new ArrayList<>();
            for (String op : f == null ? new ArrayList<String>() : strs(f.get("options"))) { int k = 0; for (Map<String, Object> r : rows) if (op != null && op.equals(catStr(r, field))) k++; items.add(m("label", op, "count", (double) k, "pct", (double) k / n)); }
            breakdowns.add(m("field", field, "label", s(b, "label"), "items", items));
        }
        out.put("breakdowns", breakdowns);
        long[] ts = new long[n]; for (int i = 0; i < n; i++) ts[i] = parseTs(rows.get(i).get("incidentAt"));
        AccidentAnalytics.timeCounts(out, ts, now);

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

    public static Map<String, Object> analyzeModule(Map<String, Object> schema, List<Map<String, Object>> surveys, List<Map<String, Object>> reports, String group, int days, long now, String version) {
        String g = group == null || group.isEmpty() ? "all" : group;
        Map<String, Object> s = analyzeSurvey(schema, surveys, g, days, now);
        Map<String, Object> a = schema.get("report") instanceof Map ? analyzeIncidents(schema, reports, days, now) : null;
        return m("engine", "java", "version", version, "module", s(M(schema.get("meta")), "module"), "generatedAt", Engine.iso(now),
                "filters", m("group", g, "days", (double) days, "now", (double) now), "survey", s, "incident", a);
    }
}
