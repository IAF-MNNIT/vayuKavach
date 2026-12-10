package in.gov.iaf.analytics;

import java.util.*;
import static in.gov.iaf.analytics.Json.m;
import static in.gov.iaf.analytics.SurveyAnalytics.str;
import static in.gov.iaf.analytics.SurveyAnalytics.arr;

/** Accident analytics. 1:1 port of mobile-app/src/engine/accident.js */
public final class AccidentAnalytics {
    private AccidentAnalytics() {}
    static final String[] SEVERITY = {"Minor", "Moderate Injury", "Critical"};
    static final String[] VEHICLE = {"IAF Vehicle", "Civilian", "Both"};
    static final String[] WEATHER = {"Clear", "Rain", "Fog / Mist", "Dust / Haze"};
    static final String[] ROAD = {"Good / Dry", "Wet / Slippery", "Potholes / Damaged", "Under Construction", "Poorly Lit"};
    static final String[] CATEGORY = {"Two-wheeler", "Four-wheeler", "Heavy vehicle", "Pedestrian involved"};
    static final long IST = 19800000L;

    static double epdo(Map<String, Object> r) {
        String s = str(r, "severity");
        if ("Minor".equals(s)) return 1; if ("Moderate Injury".equals(s)) return 3.5; if ("Critical".equals(s)) return 9.5; return 1;
    }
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
        for (String o : options) { int k = 0; for (Map<String, Object> r : rows) if (o.equals(str(r, key))) k++; double[] ci = Stats.wilson(k, n);
            out.add(m("label", o, "count", (double) k, "pct", n > 0 ? (double) k / n : 0.0, "ciLo", ci[0], "ciHi", ci[1])); }
        return out;
    }
    static boolean injury(Map<String, Object> r) { String s = str(r, "severity"); return "Moderate Injury".equals(s) || "Critical".equals(s); }
    static boolean adverse(Map<String, Object> r) { String rc = str(r, "roadCondition"); return !"Clear".equals(str(r, "weather")) || (rc != null && !rc.isEmpty() && !"Good / Dry".equals(rc)); }
    static long t(Map<String, Object> r, String k) { return Engine.parseTime(str(r, k)); }

    public static Map<String, Object> analyze(List<Map<String, Object>> all, int days, long now) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> r : all) { long tt = t(r, "incidentAt"); if (tt == Long.MIN_VALUE) continue; if (days > 0 && now - tt > days * 86400000L) continue; rows.add(r); }
        int n = rows.size(); Map<String, Object> out = m("n", (double) n, "nTotal", (double) all.size());
        if (n == 0) return out;
        out.put("severity", cat(rows, "severity", SEVERITY)); out.put("vehicleType", cat(rows, "vehicleType", VEHICLE));
        out.put("weather", cat(rows, "weather", WEATHER)); out.put("road", cat(rows, "roadCondition", ROAD)); out.put("category", cat(rows, "vehicleCategory", CATEGORY));
        double[] w = new double[n]; for (int i = 0; i < n; i++) w[i] = epdo(rows.get(i));
        out.put("epdoTotal", Stats.sum(w)); out.put("epdoMean", Stats.mean(w));
        double cas = 0; for (Map<String, Object> r : rows) { Object c = r.get("casualties"); if (c instanceof Number) cas += ((Number) c).doubleValue(); else if (c != null) { try { cas += Double.parseDouble(c.toString()); } catch (Exception e) { /* ignore */ } } }
        out.put("casualties", cas);
        int inj = 0; for (Map<String, Object> r : rows) if (injury(r)) inj++;
        out.put("injuryRate", (double) inj / n);

        out.put("severityByVehicle", crossTab(rows, "vehicleType", VEHICLE));
        out.put("severityByWeather", crossTab(rows, "weather", WEATHER));

        int a = 0, b = 0, c = 0, d = 0;
        for (Map<String, Object> r : rows) { boolean adv = adverse(r), in = injury(r); if (adv && in) a++; else if (adv) b++; else if (in) c++; else d++; }
        Map<String, Object> ar = m("a", (double) a, "b", (double) b, "c", (double) c, "d", (double) d, "nAdverse", (double) (a + b), "nClear", (double) (c + d), "p", Stats.fisherExact(a, b, c, d));
        ar.putAll(Stats.relativeRisk(a, b, c, d)); out.put("adverseRisk", ar);

        // hotspots
        Map<String, List<Map<String, Object>>> groups = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) { String k = normLoc(str(r, "location")); if (k.isEmpty()) continue; groups.computeIfAbsent(k, x -> new ArrayList<>()).add(r); }
        int L = groups.size(); double expected = L > 0 ? (double) n / L : 0; double epdoTotal = Stats.sum(w);
        List<Map<String, Object>> hs = new ArrayList<>();
        for (Map.Entry<String, List<Map<String, Object>>> e : groups.entrySet()) {
            List<Map<String, Object>> g = e.getValue(); int count = g.size(), crit = 0; double ep = 0; long latest = 0; List<Object> ids = new ArrayList<>();
            for (Map<String, Object> r : g) { if ("Critical".equals(str(r, "severity"))) crit++; ep += epdo(r); long tt = t(r, "incidentAt"); if (tt > latest) latest = tt; ids.add(str(r, "id")); }
            double p = Stats.poissonUpper(count, expected); String tag = "LOW";
            if (count >= 3 || (count >= 2 && crit >= 1) || (p < 0.05 && count >= 2)) tag = "HIGH RISK"; else if (count >= 2 || crit >= 1) tag = "ELEVATED";
            hs.add(m("location", str(g.get(0), "location"), "key", e.getKey(), "count", (double) count, "critical", (double) crit, "epdo", ep, "share", (double) count / n,
                    "poissonP", p, "tag", tag, "latest", Engine.iso(latest), "ids", ids));
        }
        hs.sort((x, y) -> {
            double c1 = SurveyAnalytics.d(y, "epdo") - SurveyAnalytics.d(x, "epdo"); if (c1 != 0) return c1 > 0 ? 1 : -1;
            double c2 = SurveyAnalytics.d(y, "count") - SurveyAnalytics.d(x, "count"); if (c2 != 0) return c2 > 0 ? 1 : -1;
            return ((String) x.get("key")).compareTo((String) y.get("key"));
        });
        out.put("hotspots", new ArrayList<Object>(hs)); out.put("distinctLocations", (double) L);
        int topN = Math.min(hs.size(), Math.max(1, (int) Math.ceil(L * 0.2))); double ti = 0, te = 0;
        for (int i = 0; i < topN; i++) { ti += SurveyAnalytics.d(hs.get(i), "count"); te += SurveyAnalytics.d(hs.get(i), "epdo"); }
        out.put("concentration", m("topLocations", (double) topN, "shareOfIncidents", ti / n, "shareOfEpdo", te / epdoTotal));

        // temporal
        double[][] parts = new double[n][]; for (int i = 0; i < n; i++) parts[i] = istParts(t(rows.get(i), "incidentAt"));
        int[] byHour = new int[24], byPeriod = new int[4], byDow = new int[7]; double[] hours = new double[n];
        for (int i = 0; i < n; i++) { byHour[(int) Math.floor(parts[i][0])]++; byPeriod[(int) Math.floor(parts[i][0] / 6)]++; byDow[(int) parts[i][1]]++; hours[i] = parts[i][0]; }
        int best = -1, bestStart = 0;
        for (int h = 0; h < 24; h++) { int s = byHour[h] + byHour[(h + 1) % 24] + byHour[(h + 2) % 24]; if (s > best) { best = s; bestStart = h; } }
        int weekend = byDow[0] + byDow[6], weekday = n - weekend, dark = 0;
        for (double[] p : parts) if (p[0] < 6 || p[0] >= 19) dark++;
        double[] dowD = new double[7], perD = new double[4]; for (int i = 0; i < 7; i++) dowD[i] = byDow[i]; for (int i = 0; i < 4; i++) perD[i] = byPeriod[i];
        out.put("temporal", m("byHour", byHour, "byPeriod", byPeriod, "byDow", byDow,
                "peakWindow", m("start", (double) bestStart, "end", (double) ((bestStart + 3) % 24), "count", (double) best, "share", (double) best / n),
                "weekendRateRatio", weekday > 0 ? (weekend / 2.0) / (weekday / 5.0) : null, "weekend", (double) weekend, "weekday", (double) weekday,
                "circular", Stats.circularHours(hours), "darkHours", (double) dark, "darkShare", (double) dark / n, "darkExpectedShare", 11 / 24.0,
                "darkP", Stats.binomUpper(dark, n, 11 / 24.0), "dowGof", Stats.chiSquareGOF(dowD), "periodGof", Stats.chiSquareGOF(perD)));

        // trend
        double nowMi = istParts(now)[2]; double[] months = new double[6]; double[] mc = new double[6]; double[] xi = new double[6]; List<Object> labels = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            months[i] = nowMi - (5 - i); xi[i] = i; int cnt = 0; for (double[] p : parts) if (p[2] == months[i]) cnt++; mc[i] = cnt;
            long mi = (long) months[i]; labels.add(Math.floorDiv(mi, 12) + "-" + String.format("%02d", mi % 12 + 1));
        }
        double[] reg = Stats.linreg(xi, mc);
        List<Long> times = new ArrayList<>(); for (Map<String, Object> r : rows) times.add(t(r, "incidentAt")); Collections.sort(times);
        double[] gaps = new double[Math.max(0, times.size() - 1)]; for (int i = 1; i < times.size(); i++) gaps[i - 1] = (times.get(i) - times.get(i - 1)) / 86400000.0;
        long lastCrit = Long.MIN_VALUE; for (Map<String, Object> r : rows) if ("Critical".equals(str(r, "severity"))) lastCrit = Math.max(lastCrit, t(r, "incidentAt"));
        int last30 = 0, prev30 = 0; for (Map<String, Object> r : rows) { long g = now - t(r, "incidentAt"); if (g <= 30 * 86400000L) last30++; else if (g <= 60 * 86400000L) prev30++; }
        out.put("trend", m("months", labels, "counts", mc, "slope", reg[0], "p", reg[3], "r2", reg[2],
                "meanGapDays", gaps.length > 0 ? Stats.mean(gaps) : null,
                "daysSinceLastCritical", lastCrit == Long.MIN_VALUE ? null : (double) Math.max(0L, Math.floorDiv(now - lastCrit, 86400000L)), // clamp: clocks ahead
                "daysSinceLast", (double) Math.max(0L, Math.floorDiv(now - times.get(times.size() - 1), 86400000L)), "last30", (double) last30, "prev30", (double) prev30));

        // reporting
        List<Double> lags = new ArrayList<>(); int anon = 0, photo = 0;
        for (Map<String, Object> r : rows) {
            long rp = t(r, "reportedAt"), ic = t(r, "incidentAt");
            if (rp != Long.MIN_VALUE) { double lg = (rp - ic) / 3600000.0; if (lg >= 0) lags.add(lg); }
            if (Boolean.TRUE.equals(r.get("anonymous"))) anon++;
            if (hasPhoto(r)) photo++;
        }
        int w24 = 0; for (double v : lags) if (v <= 24) w24++;
        out.put("reporting", m("anonymousPct", (double) anon / n, "withPhotoPct", (double) photo / n,
                "medianLagHours", lags.isEmpty() ? null : Stats.median(arr(lags)), "within24hPct", lags.isEmpty() ? null : (double) w24 / lags.size()));
        List<String> texts = new ArrayList<>(); for (Map<String, Object> r : rows) { String s = str(r, "description"); if (s != null && !s.trim().isEmpty()) texts.add(s); }
        out.put("themes", Text.themes(texts)); out.put("terms", Text.topTerms(texts, 10));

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
    static Map<String, Object> crossTab(List<Map<String, Object>> rows, String key, String[] rowsL) {
        int[][] tab = new int[rowsL.length][SEVERITY.length];
        for (Map<String, Object> r : rows) for (int i = 0; i < rowsL.length; i++) for (int j = 0; j < SEVERITY.length; j++) if (rowsL[i].equals(str(r, key)) && SEVERITY[j].equals(str(r, "severity"))) tab[i][j]++;
        Map<String, Object> o = m("rows", Arrays.asList((Object[]) rowsL), "cols", Arrays.asList((Object[]) SEVERITY), "table", SurveyAnalytics.tableList(tab));
        o.putAll(Stats.chiSquareIndependence(tab)); return o;
    }
}
