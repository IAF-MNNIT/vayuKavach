package in.gov.iaf.analytics;

import java.util.*;
import java.util.function.Predicate;
import static in.gov.iaf.analytics.Json.m;

/** Survey analytics. 1:1 port of mobile-app/src/engine/survey.js */
public final class SurveyAnalytics {
    private SurveyAnalytics() {}
    static final String[] Q6 = new String[16], Q17 = new String[13];
    static { for (int i = 0; i < 16; i++) Q6[i] = "q6_" + (i + 1); for (int i = 0; i < 13; i++) Q17[i] = "q17_" + (i + 1); }
    static final String[] Q6_SHORT = {"Over-speeding", "Rash driving", "Wrong side", "Red-light jumping", "Lane indiscipline", "Dangerous overtaking", "Tailgating", "No indicators", "Mobile phone use", "Drunk driving", "Drowsy medication", "Fatigue", "Rules knowledge", "Skill / training", "Time pressure", "Improper parking"};
    static final String[] Q17_SHORT = {"Potholes", "Road design", "Road signs", "Street lighting", "Low visibility", "Congestion", "Junction design", "Pedestrian infra", "Illegal parking", "Stray animals", "Weak enforcement", "Vehicle growth", "Vehicle condition"};
    static final String[] Q6_LABEL = {"Over Speeding", "Rash or Aggressive driving", "Wrong side driving", "Jumping red lights", "Not maintaining lane discipline", "Dangerous overtaking", "Following another vehicle too closely", "Not giving indicators before turning", "Using a mobile phone while driving", "Driving after consuming alcohol", "Driving after taking medicines or drugs that cause drowsiness", "Driving when tired or sleepy", "Lack of knowledge of traffic rules/signs", "Lack of driving skill or training", "Pressure to reach a destination quickly", "Improper parking practices"};
    static final String[] Q17_LABEL = {"Potholes or damaged roads", "Poor road design, sharp bends, or narrow roads", "Inadequate or unclear road signs", "Poor street lighting at night", "Poor visibility due to fog, rain, or dust", "Traffic congestion", "Poorly designed intersections or junctions", "Lack of pedestrian crossings or footpaths", "Illegal parking on roads", "Animals on the road", "Weak traffic enforcement", "Increase in number of vehicles", "Poor Vehicle Condition"};
    static final String[] O_Q1 = {"YES", "NO"}, O_Q2 = {"TWO WHEELER", "FOUR WHEELER", "BOTH"}, O_Q3 = {"18-25", "26-35", "36-45", "46-55", "Above 55"},
            O_Q4 = {"Male", "Female"}, O_Q5 = {"Less than 5 Year", "6-15 Years", "More than 15 Years"},
            O_Q18 = {"Driver behavior", "Poor road conditions", "Weak enforcement", "Weather conditions", "Poor vehicle condition", "Other"},
            O_Q19 = {"Stricter penalties for violations", "Better driver education and training", "Improved road maintenance", "Better traffic policing", "More cameras and automated enforcement", "Awareness campaigns", "Better public transport to reduce vehicle numbers", "Improved road signage and lighting", "Regular vehicle inspection", "Other"},
            O_CMD = {"WAC", "SWAC", "CAC", "EAC", "SAC", "TC", "MC"};
    static final List<String> OFFICERS = Arrays.asList("Air Commodore", "Group Captain", "Wing Commander", "Squadron Leader", "Flight Lieutenant", "Flying Officer");

    static final class Pair { final String key, label, in, out; final boolean safeLow, strict;
        Pair(String k, String l, String i, String o, boolean sl, boolean st) { key = k; label = l; in = i; out = o; safeLow = sl; strict = st; } }
    static final Pair[] PAIRS = {
        new Pair("helmet", "Helmet / seat-belt (self)", "q7", "q8", true, false),
        new Pair("pillion", "Pillion / co-passenger protection", "q9", "q10", true, false),
        new Pair("phone", "Mobile phone while driving", "q11", "q12", false, false),
        new Pair("alcohol", "Driving after alcohol", "q13", "q14", false, true),
        new Pair("fatigue", "Driving while sleepy / tired", "q15", "q16", false, false),
    };
    static final String[][] KNOW_DO = {{"phone", "Mobile phone use", "q6_9", "q12", "phone"}, {"alcohol", "Drunk driving", "q6_10", "q14", "alcohol"}, {"fatigue", "Fatigue", "q6_12", "q16", "fatigue"}};

    static boolean isCompliant(Pair p, double v) { if (p.safeLow) return p.strict ? v == 1 : v <= 2; return p.strict ? v == 5 : v >= 4; }
    static double riskOf(Pair p, double v) { return p.safeLow ? (v - 1) / 4 : (5 - v) / 4; }
    static String rankCategory(Object rank) { return OFFICERS.contains(String.valueOf(rank)) ? "Officers" : "Airmen"; }

    static Double num(Map<String, Object> r, String k) {
        Object x = r.get(k); if (x == null) return null; double v;
        if (x instanceof Number) v = ((Number) x).doubleValue();
        else { String s = x.toString().trim(); if (s.isEmpty()) return null; try { v = Double.parseDouble(s); } catch (Exception e) { return null; } }
        return (v >= 1 && v <= 5 && Math.floor(v) == v) ? v : null;
    }
    static String str(Map<String, Object> r, String k) { Object x = r.get(k); return x == null ? null : x.toString(); }
    static double[] arr(List<Double> l) { double[] a = new double[l.size()]; for (int i = 0; i < a.length; i++) a[i] = l.get(i); return a; }
    static double[] vals(List<Map<String, Object>> rows, String k) { List<Double> a = new ArrayList<>(); for (Map<String, Object> r : rows) { Double v = num(r, k); if (v != null) a.add(v); } return arr(a); }

    static Map<String, Object> catBlock(List<Map<String, Object>> rows, String key, String[] options) {
        int n = rows.size(); List<Object> items = new ArrayList<>();
        for (String o : options) {
            int c = 0; for (Map<String, Object> r : rows) if (o.equals(str(r, key))) c++;
            double[] ci = Stats.wilson(c, n);
            items.add(m("label", o, "count", (double) c, "pct", n > 0 ? (double) c / n : 0.0, "ciLo", ci[0], "ciHi", ci[1]));
        }
        return m("key", key, "n", (double) n, "items", items);
    }

    static Map<String, Object> likertItem(List<Map<String, Object>> rows, String id, String label, String shrt, boolean reverse) {
        double[] raw = vals(rows, id); double[] a = new double[raw.length];
        for (int i = 0; i < raw.length; i++) a[i] = reverse ? 6 - raw[i] : raw[i];
        int[] dist = new int[5]; for (double v : a) dist[(int) v - 1]++;
        int n = a.length, t2 = dist[3] + dist[4], b2 = dist[0] + dist[1];
        double[] ci = Stats.meanCI(a), t2ci = Stats.wilson(t2, n);
        return m("id", id, "label", label, "short", shrt, "n", (double) n,
                "mean", Stats.mean(a), "sd", Stats.sd(a), "median", Stats.median(a), "q1", Stats.quantile(a, 0.25), "q3", Stats.quantile(a, 0.75),
                "ciLo", ci[0], "ciHi", ci[1], "t2b", n > 0 ? (double) t2 / n : 0.0, "t2bLo", t2ci[0], "t2bHi", t2ci[1], "b2b", n > 0 ? (double) b2 / n : 0.0,
                "netScore", n > 0 ? (double) (t2 - b2) / n : 0.0, "dist", dist, "consensus", Stats.consensus(dist));
    }

    static double d(Map<String, Object> mm, String k) { Object o = mm.get(k); return o == null ? Double.NaN : ((Number) o).doubleValue(); }
    static double nz(double v) { return Double.isNaN(v) ? 0 : v; }

    static Map<String, Object> scaleBlock(List<Map<String, Object>> rows, String[] ids, String[] labels, String[] shorts, boolean reverse) {
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < ids.length; i++) items.add(likertItem(rows, ids[i], labels[i], shorts[i], reverse));
        List<double[]> mat = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            boolean ok = true; for (String id : ids) if (num(r, id) == null) { ok = false; break; }
            if (!ok) continue;
            double[] row = new double[ids.length]; for (int j = 0; j < ids.length; j++) { double v = num(r, ids[j]); row[j] = reverse ? 6 - v : v; }
            mat.add(row);
        }
        double[][] matrix = mat.toArray(new double[0][]);
        Object[] cr = Stats.cronbach(matrix);
        for (int i = 0; i < items.size(); i++) {
            items.get(i).put("alphaIfDeleted", cr[1] == null ? null : ((double[]) cr[1])[i]);
            items.get(i).put("itemTotal", cr[2] == null ? null : ((double[]) cr[2])[i]);
        }
        Integer[] order = new Integer[ids.length]; for (int i = 0; i < order.length; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> {
            double x = nz(d(items.get(b), "mean") - d(items.get(a), "mean")); if (x != 0) return x > 0 ? 1 : -1;
            double y = nz(d(items.get(b), "t2b") - d(items.get(a), "t2b")); if (y != 0) return y > 0 ? 1 : -1;
            return a - b;
        });
        for (int r = 0; r < order.length; r++) items.get(order[r]).put("rank", (double) (r + 1));
        int k = ids.length; double[][] corr = new double[k][k]; for (double[] row : corr) Arrays.fill(row, 1);
        List<Map<String, Object>> pairs = new ArrayList<>();
        for (int i = 0; i < k; i++) for (int j = i + 1; j < k; j++) {
            double[] x = new double[matrix.length], y = new double[matrix.length];
            for (int q = 0; q < matrix.length; q++) { x[q] = matrix[q][i]; y[q] = matrix[q][j]; }
            double[] s = Stats.spearman(x, y); double rho = Double.isNaN(s[0]) ? 0 : s[0];
            corr[i][j] = rho; corr[j][i] = rho;
            pairs.add(m("a", shorts[i], "b", shorts[j], "ia", (double) i, "ib", (double) j, "rho", rho, "p", s[1]));
        }
        pairs.sort((x, y) -> {
            double c = Math.abs(d(y, "rho")) - Math.abs(d(x, "rho")); if (c != 0) return c > 0 ? 1 : -1;
            double c2 = d(x, "ia") - d(y, "ia"); if (c2 != 0) return c2 > 0 ? 1 : -1;
            return Double.compare(d(x, "ib"), d(y, "ib"));
        });
        double[] respIdx = new double[matrix.length]; for (int i = 0; i < matrix.length; i++) respIdx[i] = (Stats.mean(matrix[i]) - 1) / 4;
        List<Object> corrL = new ArrayList<>(); for (double[] row : corr) corrL.add(row);
        List<Object> ord = new ArrayList<>(); for (Integer o : order) ord.add((double) o);
        return m("items", new ArrayList<Object>(items), "order", ord, "nComplete", (double) matrix.length, "alpha", cr[0],
                "corr", corrL, "topPairs", new ArrayList<Object>(pairs.subList(0, Math.min(6, pairs.size()))), "indexMean", Stats.mean(respIdx), "indexValues", respIdx);
    }

    static List<Map<String, Object>> filter(List<Map<String, Object>> rows, Predicate<Map<String, Object>> p) { List<Map<String, Object>> o = new ArrayList<>(); for (Map<String, Object> r : rows) if (p.test(r)) o.add(r); return o; }
    static int count(List<Map<String, Object>> rows, Predicate<Map<String, Object>> p) { int c = 0; for (Map<String, Object> r : rows) if (p.test(r)) c++; return c; }

    public static Map<String, Object> analyze(List<Map<String, Object>> rowsAll, String rankGroup, String command, int days, long now) {
        List<Map<String, Object>> rows = filter(rowsAll, r -> {
            if (rankGroup != null && !rankGroup.equals("all") && !rankCategory(r.get("rank")).equals(rankGroup)) return false;
            if (command != null && !command.equals("all") && !command.equals(str(r, "command"))) return false;
            if (days > 0) { long t = Engine.parseTime(str(r, "timestamp")); if (t != Long.MIN_VALUE && now - t > days * 86400000L) return false; }
            return true;
        });
        int n = rows.size();
        Map<String, Object> out = m("n", (double) n, "nTotal", (double) rowsAll.size(), "marginOfError", n > 0 ? Stats.Z95 * Math.sqrt(0.25 / n) : null);
        if (n == 0) return out;

        List<Map<String, Object>> rg = new ArrayList<>(); for (Map<String, Object> r : rows) rg.add(m("g", rankCategory(r.get("rank"))));
        Map<String, Object> q1 = catBlock(rows, "q1", O_Q1);
        out.put("demographics", m("q1", q1, "q2", catBlock(rows, "q2", O_Q2), "q3", catBlock(rows, "q3", O_Q3), "q4", catBlock(rows, "q4", O_Q4),
                "q5", catBlock(rows, "q5", O_Q5), "command", catBlock(rows, "command", O_CMD), "rankGroup", catBlock(rg, "g", new String[]{"Officers", "Airmen"})));
        out.put("unlicensedPct", d(itemAt(q1, 1), "pct"));
        out.put("q6", scaleBlock(rows, Q6, Q6_LABEL, Q6_SHORT, false));
        out.put("q17", scaleBlock(rows, Q17, Q17_LABEL, Q17_SHORT, true));

        // ---------- inside vs outside ----------
        List<Map<String, Object>> pairRes = new ArrayList<>();
        for (Pair p : PAIRS) {
            List<Map<String, Object>> both = filter(rows, r -> num(r, p.in) != null && num(r, p.out) != null);
            int mm = both.size(); double[] ins = new double[mm], outs = new double[mm], ri = new double[mm], ro = new double[mm];
            for (int i = 0; i < mm; i++) { ins[i] = num(both.get(i), p.in); outs[i] = num(both.get(i), p.out); ri[i] = riskOf(p, ins[i]); ro[i] = riskOf(p, outs[i]); }
            Map<String, Double> w = Stats.wilcoxon(ri, ro);
            int bc = 0, cb = 0, ci = 0, co = 0;
            for (int i = 0; i < mm; i++) { boolean a = isCompliant(p, ins[i]), b = isCompliant(p, outs[i]); if (a) ci++; if (b) co++; if (a && !b) bc++; if (!a && b) cb++; }
            double[] wi = Stats.wilson(ci, mm), wo = Stats.wilson(co, mm);
            int[] dIn = new int[5], dOut = new int[5]; for (double v : ins) dIn[(int) v - 1]++; for (double v : outs) dOut[(int) v - 1]++;
            pairRes.add(m("key", p.key, "label", p.label, "inside", p.in, "outside", p.out, "n", (double) mm,
                    "complianceIn", mm > 0 ? (double) ci / mm : 0.0, "complianceInLo", wi[0], "complianceInHi", wi[1],
                    "complianceOut", mm > 0 ? (double) co / mm : 0.0, "complianceOutLo", wo[0], "complianceOutHi", wo[1],
                    "gapPts", mm > 0 ? (double) (ci - co) / mm : 0.0, "riskIn", Stats.mean(ri), "riskOut", Stats.mean(ro), "distIn", dIn, "distOut", dOut,
                    "wilcoxon", m("n", w.get("n"), "z", w.get("z"), "p", w.get("p"), "r", w.get("r"), "worseOutside", w.get("pos"), "betterOutside", w.get("neg"), "signP", w.get("signP")),
                    "mcnemar", m("lostOutside", (double) bc, "gainedOutside", (double) cb, "p", Stats.binomTwoSidedHalf(bc, bc + cb))));
        }
        double[] wp = new double[pairRes.size()]; for (int i = 0; i < wp.length; i++) wp[i] = d(sub(pairRes.get(i), "wilcoxon"), "p");
        double[] q = Stats.benjaminiHochberg(wp);
        for (int i = 0; i < wp.length; i++) sub(pairRes.get(i), "wilcoxon").put("q", q[i]);
        out.put("campusGap", new ArrayList<Object>(pairRes));

        List<Map<String, Object>> sp = filter(rows, r -> num(r, "q8") != null && num(r, "q10") != null);
        double[] s8 = new double[sp.size()], s10 = new double[sp.size()];
        for (int i = 0; i < sp.size(); i++) { s8[i] = num(sp.get(i), "q8"); s10[i] = num(sp.get(i), "q10"); }
        Map<String, Double> wsp = Stats.wilcoxon(s8, s10);
        out.put("selfVsPillion", m("n", (double) sp.size(), "selfMean", Stats.mean(s8), "pillionMean", Stats.mean(s10), "z", wsp.get("z"), "p", wsp.get("p"), "r", wsp.get("r"), "pillionWorse", wsp.get("pos")));

        // ---------- risk index ----------
        List<Map<String, Object>> riskRows = filter(rows, r -> { for (Pair p : PAIRS) if (num(r, p.out) == null || num(r, p.in) == null) return false; return true; });
        int rn = riskRows.size(); double[] idxOut = new double[rn], idxIn = new double[rn];
        for (int i = 0; i < rn; i++) {
            double so = 0, si = 0; for (Pair p : PAIRS) { so += riskOf(p, num(riskRows.get(i), p.out)); si += riskOf(p, num(riskRows.get(i), p.in)); }
            idxOut[i] = 100 * (so / PAIRS.length); idxIn[i] = 100 * (si / PAIRS.length);
        }
        int[] bins = new int[5]; for (double v : idxOut) bins[Math.min(4, (int) Math.floor(v / 20))]++;
        int low = 0, mod = 0, high = 0; for (double v : idxOut) { if (v < 25) low++; else if (v < 50) mod++; else high++; }
        List<Object> rounded = new ArrayList<>(); for (double v : idxOut) rounded.add(Math.round(v * 10) / 10.0);
        String[] rgs = {"Officers", "Airmen"}; double[][] rgv = new double[2][];
        for (int g = 0; g < 2; g++) { List<Double> l = new ArrayList<>(); for (int i = 0; i < rn; i++) if (rankCategory(riskRows.get(i).get("rank")).equals(rgs[g])) l.add(idxOut[i]); rgv[g] = arr(l); }
        double[] mwR = Stats.mannWhitney(rgv[0], rgv[1]);
        double[][] gv = new double[2][];
        for (int g = 0; g < 2; g++) { List<Double> l = new ArrayList<>(); for (int i = 0; i < rn; i++) if (O_Q4[g].equals(str(riskRows.get(i), "q4"))) l.add(idxOut[i]); gv[g] = arr(l); }
        double[] mwG = Stats.mannWhitney(gv[0], gv[1]);
        double[] expOrd = new double[rn], ageOrd = new double[rn];
        for (int i = 0; i < rn; i++) { expOrd[i] = Arrays.asList(O_Q5).indexOf(str(riskRows.get(i), "q5")) + 1; ageOrd[i] = Arrays.asList(O_Q3).indexOf(str(riskRows.get(i), "q3")) + 1; }
        Map<String, Double> wIdx = Stats.wilcoxon(idxIn, idxOut);
        double[] et = Stats.spearman(expOrd, idxOut), at = Stats.spearman(ageOrd, idxOut);
        Map<String, Object> byAge = groupTest(riskRows, idxOut, "q3", O_Q3), byExp = groupTest(riskRows, idxOut, "q5", O_Q5), byVeh = groupTest(riskRows, idxOut, "q2", O_Q2);
        out.put("riskIndex", m("n", (double) rn, "mean", Stats.mean(idxOut), "sd", Stats.sd(idxOut), "median", Stats.median(idxOut),
                "q1", Stats.quantile(idxOut, 0.25), "q3", Stats.quantile(idxOut, 0.75), "min", Stats.min(idxOut), "max", Stats.max(idxOut),
                "insideMean", Stats.mean(idxIn), "shift", m("z", wIdx.get("z"), "p", wIdx.get("p"), "r", wIdx.get("r")),
                "histogram", bins, "segments", m("low", (double) low, "moderate", (double) mod, "high", (double) high), "values", rounded,
                "byAge", byAge, "byExperience", byExp, "byVehicle", byVeh,
                "byRank", m("officers", rgv[0].length > 0 ? Stats.median(rgv[0]) : null, "airmen", rgv[1].length > 0 ? Stats.median(rgv[1]) : null, "nOfficers", (double) rgv[0].length, "nAirmen", (double) rgv[1].length, "z", mwR[1], "p", mwR[2], "r", mwR[3]),
                "byGender", m("male", gv[0].length > 0 ? Stats.median(gv[0]) : null, "female", gv[1].length > 0 ? Stats.median(gv[1]) : null, "nMale", (double) gv[0].length, "nFemale", (double) gv[1].length, "p", mwG[2]),
                "experienceTrend", m("rho", et[0], "p", et[1], "n", et[2]), "ageTrend", m("rho", at[0], "p", at[1], "n", at[2])));

        // ---------- knowing-doing ----------
        List<Object> kd = new ArrayList<>();
        for (String[] k : KNOW_DO) {
            Pair pair = null; for (Pair p : PAIRS) if (p.key.equals(k[4])) pair = p; final Pair pp = pair;
            List<Map<String, Object>> aware = filter(rows, r -> num(r, k[2]) != null && num(r, k[2]) >= 4 && num(r, k[3]) != null);
            int still = count(aware, r -> !isCompliant(pp, num(r, k[3])));
            double[] ci = Stats.wilson(still, aware.size());
            List<Map<String, Object>> all = filter(rows, r -> num(r, k[2]) != null && num(r, k[3]) != null);
            double[] x = new double[all.size()], y = new double[all.size()];
            for (int i = 0; i < all.size(); i++) { x[i] = num(all.get(i), k[2]); y[i] = riskOf(pp, num(all.get(i), k[3])); }
            double[] rs = Stats.spearman(x, y);
            kd.add(m("key", k[0], "label", k[1], "aware", (double) aware.size(), "stillDo", (double) still, "pct", aware.size() > 0 ? (double) still / aware.size() : 0.0, "ciLo", ci[0], "ciHi", ci[1], "rho", rs[0], "p", rs[1]));
        }
        out.put("knowingDoing", kd);

        // ---------- attribution ----------
        List<Map<String, Object>> hv = filter(rows, r -> { boolean a = false, b = false; for (String id : Q6) if (num(r, id) != null) a = true; for (String id : Q17) if (num(r, id) != null) b = true; return a && b; });
        double[] hI = new double[hv.size()], eI = new double[hv.size()];
        for (int i = 0; i < hv.size(); i++) {
            List<Double> a = new ArrayList<>(), b = new ArrayList<>();
            for (String id : Q6) { Double v = num(hv.get(i), id); if (v != null) a.add(v); }
            for (String id : Q17) { Double v = num(hv.get(i), id); if (v != null) b.add(6 - v); }
            hI[i] = (Stats.mean(arr(a)) - 1) / 4; eI[i] = (Stats.mean(arr(b)) - 1) / 4;
        }
        Map<String, Double> wa = Stats.wilcoxon(eI, hI);
        out.put("attribution", m("n", (double) hv.size(), "human", Stats.mean(hI), "environment", Stats.mean(eI), "z", wa.get("z"), "p", wa.get("p"), "r", wa.get("r"), "humanHigher", wa.get("pos")));

        // ---------- Q18 ----------
        Map<String, Object> q18 = catBlock(rows, "q18", O_Q18);
        List<Double> qc = new ArrayList<>();
        for (Object o : (List<?>) q18.get("items")) { @SuppressWarnings("unchecked") Map<String, Object> it = (Map<String, Object>) o; if (!"Other".equals(it.get("label")) || d(it, "count") > 0) qc.add(d(it, "count")); }
        q18.put("gof", Stats.chiSquareGOF(arr(qc)));
        q18.put("evenness", Stats.evenness(arr(qc)));
        int[][] tab = new int[O_Q2.length][O_Q18.length];
        for (int i = 0; i < O_Q2.length; i++) for (int j = 0; j < O_Q18.length; j++) { final int ii = i, jj = j; tab[i][j] = count(rows, r -> O_Q2[ii].equals(str(r, "q2")) && O_Q18[jj].equals(str(r, "q18"))); }
        Map<String, Object> bv = m("rows", Arrays.asList((Object[]) O_Q2), "cols", Arrays.asList((Object[]) O_Q18), "table", tableList(tab)); bv.putAll(Stats.chiSquareIndependence(tab));
        q18.put("byVehicle", bv);
        int ob = count(rows, r -> rankCategory(r.get("rank")).equals("Officers") && "Driver behavior".equals(str(r, "q18")));
        int on = count(rows, r -> rankCategory(r.get("rank")).equals("Officers") && !"Driver behavior".equals(str(r, "q18")));
        int ab = count(rows, r -> rankCategory(r.get("rank")).equals("Airmen") && "Driver behavior".equals(str(r, "q18")));
        int an = count(rows, r -> rankCategory(r.get("rank")).equals("Airmen") && !"Driver behavior".equals(str(r, "q18")));
        q18.put("behaviourByRank", m("officersBehaviour", (double) ob, "officersOther", (double) on, "airmenBehaviour", (double) ab, "airmenOther", (double) an, "p", Stats.fisherExact(ob, on, ab, an)));
        List<Object> other18 = new ArrayList<>(); for (Map<String, Object> r : rows) if ("Other".equals(str(r, "q18")) && str(r, "q18_other") != null && !str(r, "q18_other").isEmpty()) other18.add(str(r, "q18_other"));
        q18.put("otherTexts", other18);
        out.put("q18", q18);

        // ---------- Q19 ----------
        List<List<String>> sel = new ArrayList<>();
        for (Map<String, Object> r : rows) { List<String> s = new ArrayList<>(); Object o = r.get("q19"); if (o instanceof List) for (Object x : (List<?>) o) s.add(String.valueOf(x)); sel.add(s); }
        int L = O_Q19.length; List<Map<String, Object>> q19items = new ArrayList<>(); int[] cnt = new int[L];
        for (int i = 0; i < L; i++) { int c = 0; for (List<String> s : sel) if (s.contains(O_Q19[i])) c++; cnt[i] = c; double[] ci = Stats.wilson(c, n); q19items.add(m("label", O_Q19[i], "count", (double) c, "pct", (double) c / n, "ciLo", ci[0], "ciHi", ci[1])); }
        int[][] co = new int[L][L];
        for (int i = 0; i < L; i++) for (int j = 0; j < L; j++) { int c = 0; for (List<String> s : sel) if (s.contains(O_Q19[i]) && s.contains(O_Q19[j])) c++; co[i][j] = c; }
        List<Map<String, Object>> q19pairs = new ArrayList<>();
        for (int i = 0; i < L; i++) for (int j = i + 1; j < L; j++) {
            if (co[i][j] < 2) continue;
            double lift = ((double) co[i][j] / n) / (((double) cnt[i] / n) * ((double) cnt[j] / n));
            q19pairs.add(m("a", O_Q19[i], "b", O_Q19[j], "count", (double) co[i][j], "lift", lift, "ia", (double) i, "ib", (double) j));
        }
        q19pairs.sort((x, y) -> {
            double c = d(y, "count") - d(x, "count"); if (c != 0) return c > 0 ? 1 : -1;
            double l2 = d(y, "lift") - d(x, "lift"); if (l2 != 0) return l2 > 0 ? 1 : -1;
            double a2 = d(x, "ia") - d(y, "ia"); if (a2 != 0) return a2 > 0 ? 1 : -1;
            return Double.compare(d(x, "ib"), d(y, "ib"));
        });
        Integer[] ranked = new Integer[L]; for (int i = 0; i < L; i++) ranked[i] = i;
        Arrays.sort(ranked, (a, b) -> cnt[b] != cnt[a] ? cnt[b] - cnt[a] : a - b);
        double[] nsel = new double[sel.size()]; for (int i = 0; i < nsel.length; i++) nsel[i] = sel.get(i).size();
        List<Object> rk = new ArrayList<>(); for (Integer x : ranked) rk.add((double) x);
        List<Object> other19 = new ArrayList<>(); for (Map<String, Object> r : rows) if (str(r, "q19_other") != null && !str(r, "q19_other").isEmpty()) other19.add(str(r, "q19_other"));
        out.put("q19", m("items", new ArrayList<Object>(q19items), "ranking", rk, "avgSelected", Stats.mean(nsel), "cooccurrence", tableList(co),
                "topPairs", new ArrayList<Object>(q19pairs.subList(0, Math.min(5, q19pairs.size()))), "otherTexts", other19));

        // ---------- Q20 ----------
        List<String> texts = new ArrayList<>(); for (Map<String, Object> r : rows) { String t = str(r, "q20"); t = t == null ? "" : t.trim(); if (!t.isEmpty()) texts.add(t); }
        List<Object> samples = new ArrayList<>(); for (int i = texts.size() - 1; i >= Math.max(0, texts.size() - 5); i--) samples.add(texts.get(i));
        out.put("q20", m("n", (double) texts.size(), "themes", Text.themes(texts), "terms", Text.topTerms(texts, 12), "samples", samples));

        // ---------- tests ----------
        List<Map<String, Object>> tests = new ArrayList<>();
        for (Map<String, Object> r : pairRes) tests.add(m("name", "Wilcoxon signed-rank: " + r.get("label") + " inside vs outside", "p", d(sub(r, "wilcoxon"), "p"), "effect", d(sub(r, "wilcoxon"), "r")));
        tests.add(m("name", "Wilcoxon: overall risk index inside vs outside", "p", wIdx.get("p"), "effect", wIdx.get("r")));
        tests.add(m("name", "Kruskal-Wallis: risk index by age group", "p", byAge.get("p"), "effect", byAge.get("epsilon2")));
        tests.add(m("name", "Kruskal-Wallis: risk index by experience", "p", byExp.get("p"), "effect", byExp.get("epsilon2")));
        tests.add(m("name", "Kruskal-Wallis: risk index by vehicle type", "p", byVeh.get("p"), "effect", byVeh.get("epsilon2")));
        tests.add(m("name", "Mann-Whitney: risk index Officers vs Airmen", "p", mwR[2], "effect", mwR[3]));
        tests.add(m("name", "Chi-square GOF: Q18 consensus on single biggest cause", "p", sub(q18, "gof").get("p"), "effect", null));
        tests.add(m("name", "Chi-square: Q18 cause x vehicle type", "p", bv.get("p"), "effect", bv.get("cramersV")));
        tests.add(m("name", "Wilcoxon: human vs environmental attribution", "p", wa.get("p"), "effect", wa.get("r")));
        double[] tp = new double[tests.size()]; for (int i = 0; i < tp.length; i++) { double v = d(tests.get(i), "p"); tp[i] = Double.isNaN(v) || Double.isInfinite(v) ? 1 : v; }
        double[] tq = Stats.benjaminiHochberg(tp); for (int i = 0; i < tp.length; i++) tests.get(i).put("q", tq[i]);
        out.put("tests", new ArrayList<Object>(tests));
        return out;
    }

    static Map<String, Object> groupTest(List<Map<String, Object>> riskRows, double[] idx, String key, String[] options) {
        List<double[]> groups = new ArrayList<>(); List<Object> gl = new ArrayList<>();
        for (String op : options) {
            List<Double> l = new ArrayList<>(); for (int i = 0; i < riskRows.size(); i++) if (op.equals(str(riskRows.get(i), key))) l.add(idx[i]);
            double[] g = arr(l); groups.add(g); boolean e = g.length == 0;
            gl.add(m("label", op, "n", (double) g.length, "median", e ? null : Stats.median(g), "mean", e ? null : Stats.mean(g), "q1", e ? null : Stats.quantile(g, 0.25), "q3", e ? null : Stats.quantile(g, 0.75), "min", e ? null : Stats.min(g), "max", e ? null : Stats.max(g)));
        }
        double[] kw = Stats.kruskalWallis(groups);
        return m("key", key, "groups", gl, "h", kw[0], "df", kw[1], "p", kw[2], "epsilon2", kw[3]);
    }
    @SuppressWarnings("unchecked") static Map<String, Object> sub(Map<String, Object> mm, String k) { return (Map<String, Object>) mm.get(k); }
    @SuppressWarnings("unchecked") static Map<String, Object> itemAt(Map<String, Object> block, int i) { return (Map<String, Object>) ((List<Object>) block.get("items")).get(i); }
    static List<Object> tableList(int[][] t) { List<Object> l = new ArrayList<>(); for (int[] r : t) l.add(r); return l; }
}
