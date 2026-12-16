package in.gov.iaf.analytics;

import java.util.*;
import static in.gov.iaf.analytics.Json.m;
import static in.gov.iaf.analytics.SurveyAnalytics.str;

/** Road accident (witness) reports: reports per answer, where and when. 1:1 port of mobile-app/src/engine/accident.js */
public final class AccidentAnalytics {
    private AccidentAnalytics() {}
    static final String[] SEVERITY = {"Minor", "Moderate Injury", "Critical"};
    static final String[] VEHICLE = {"IAF Vehicle", "Civilian", "Both"};
    static final String[] WEATHER = {"Clear", "Rain", "Fog / Mist", "Dust / Haze"};
    static final String[] ROAD = {"Good / Dry", "Wet / Slippery", "Potholes / Damaged", "Under Construction", "Poorly Lit"};
    static final String[] CATEGORY = {"Two-wheeler", "Four-wheeler", "Heavy vehicle", "Pedestrian involved"};
    static final long IST = 19800000L;

    /** {hour, dow, monthIndex} */
    static double[] istParts(long ms) {
        long l = ms + IST; long day = Math.floorDiv(l, 86400000L); long msInDay = l - day * 86400000L;
        double hour = msInDay / 3600000.0; long dow = ((day + 4) % 7 + 7) % 7;
        long z = day + 719468; long era = Math.floorDiv(z, 146097); long doe = z - era * 146097;
        long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        long doy = doe - (365 * yoe + yoe / 4 - yoe / 100); long mp = (5 * doy + 2) / 153;
        long mo = mp < 10 ? mp + 3 : mp - 9; long y = yoe + era * 400 + (mo <= 2 ? 1 : 0);
        return new double[]{hour, dow, y * 12 + (mo - 1)};
    }
    static String normLoc(String s) { return (s == null ? "" : s).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim(); }

    static List<Object> cat(List<Map<String, Object>> rows, String key, String[] options) {
        int n = rows.size(); List<Object> out = new ArrayList<>();
        for (String o : options) { int k = 0; for (Map<String, Object> r : rows) if (o.equals(str(r, key))) k++; out.add(m("label", o, "count", (double) k, "pct", n > 0 ? (double) k / n : 0.0)); }
        return out;
    }
    static long t(Map<String, Object> r, String k) { return Engine.parseTime(str(r, k)); }

    /** reports per hour, part of the day and weekday (Indian time), and per month for the last 6 months (mirrors timeCounts) */
    static void timeCounts(Map<String, Object> out, long[] times, long now) {
        int[] byHour = new int[24], byPeriod = new int[4], byDow = new int[7]; double[][] parts = new double[times.length][];
        for (int i = 0; i < times.length; i++) { double[] p = istParts(times[i]); parts[i] = p; byHour[(int) Math.floor(p[0])]++; byPeriod[(int) Math.floor(p[0] / 6)]++; byDow[(int) p[1]]++; }
        long nowM = (long) istParts(now)[2]; List<Object> months = new ArrayList<>(); int[] counts = new int[6];
        for (int i = 5; i >= 0; i--) {
            long mi = nowM - i; months.add(Math.floorDiv(mi, 12L) + "-" + String.format(Locale.ROOT, "%02d", ((mi % 12) + 12) % 12 + 1));
            for (double[] p : parts) if ((long) p[2] == mi) counts[5 - i]++;
        }
        out.put("temporal", m("byHour", byHour, "byPeriod", byPeriod, "byDow", byDow));
        out.put("byMonth", m("months", months, "counts", counts));
    }

    public static Map<String, Object> analyze(List<Map<String, Object>> all, int days, long now) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> r : all) { long tt = t(r, "incidentAt"); if (tt == Long.MIN_VALUE) continue; if (days > 0 && now - tt > days * 86400000L) continue; rows.add(r); }
        int n = rows.size(); Map<String, Object> out = m("n", (double) n, "nTotal", (double) all.size());
        if (n == 0) return out;
        out.put("severity", cat(rows, "severity", SEVERITY)); out.put("vehicleType", cat(rows, "vehicleType", VEHICLE));
        out.put("weather", cat(rows, "weather", WEATHER)); out.put("road", cat(rows, "roadCondition", ROAD)); out.put("category", cat(rows, "vehicleCategory", CATEGORY));
        double cas = 0; for (Map<String, Object> r : rows) { Object c = r.get("casualties"); if (c instanceof Number) cas += ((Number) c).doubleValue(); else if (c != null) { try { cas += Double.parseDouble(c.toString()); } catch (Exception e) { /* ignore */ } } }
        out.put("casualties", cas);

        // locations as typed (case and punctuation ignored), most reports first
        Map<String, List<Map<String, Object>>> groups = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) { String k = normLoc(str(r, "location")); if (k.isEmpty()) continue; groups.computeIfAbsent(k, x -> new ArrayList<>()).add(r); }
        List<Map<String, Object>> locs = new ArrayList<>();
        for (Map.Entry<String, List<Map<String, Object>>> e : groups.entrySet()) {
            List<Map<String, Object>> g = e.getValue(); int crit = 0; long latest = 0; List<Object> ids = new ArrayList<>();
            for (Map<String, Object> r : g) { if ("Critical".equals(str(r, "severity"))) crit++; long tt = t(r, "incidentAt"); if (tt > latest) latest = tt; ids.add(str(r, "id")); }
            locs.add(m("location", str(g.get(0), "location"), "key", e.getKey(), "count", (double) g.size(), "critical", (double) crit, "share", (double) g.size() / n, "latest", Engine.iso(latest), "ids", ids));
        }
        locs.sort((x, y) -> {
            int c = Double.compare((double) y.get("count"), (double) x.get("count")); if (c != 0) return c;
            c = Double.compare((double) y.get("critical"), (double) x.get("critical")); if (c != 0) return c;
            c = ((String) y.get("latest")).compareTo((String) x.get("latest")); if (c != 0) return c;
            return ((String) x.get("key")).compareTo((String) y.get("key"));
        });
        out.put("locations", new ArrayList<Object>(locs)); out.put("distinctLocations", (double) groups.size());

        long[] times = new long[n]; for (int i = 0; i < n; i++) times[i] = t(rows.get(i), "incidentAt");
        timeCounts(out, times, now);

        List<Map<String, Object>> sorted = new ArrayList<>(rows);
        sorted.sort((x, y) -> Long.compare(t(y, "incidentAt"), t(x, "incidentAt")));
        List<Object> recent = new ArrayList<>();
        for (int i = 0; i < Math.min(12, sorted.size()); i++) {
            Map<String, Object> r = sorted.get(i); boolean an = Boolean.TRUE.equals(r.get("anonymous")); String wn = str(r, "witnessName");
            recent.add(m("id", str(r, "id"), "incidentAt", str(r, "incidentAt"), "location", str(r, "location"), "severity", str(r, "severity"), "vehicleType", str(r, "vehicleType"),
                    "vehicleCategory", str(r, "vehicleCategory"), "weather", str(r, "weather"), "roadCondition", str(r, "roadCondition"), "anonymous", an,
                    "reporter", an ? "Anonymous witness" : (wn == null || wn.isEmpty() ? "Witness" : wn), "description", str(r, "description") == null ? "" : str(r, "description"), "hasPhoto", hasPhoto(r)));
        }
        out.put("recent", recent);
        return out;
    }
    static boolean hasPhoto(Map<String, Object> r) { Object p = r.get("photo"); if (!(p instanceof Map)) return false; Object u = ((Map<?, ?>) p).get("uri"); return u != null && !u.toString().isEmpty(); }
}
