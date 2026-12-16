package in.gov.iaf.analytics;

import java.util.*;
import static in.gov.iaf.analytics.Json.m;

/** Road safety survey (RTA-26): people per answer. 1:1 port of mobile-app/src/engine/survey.js */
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

    static boolean isCompliant(Pair p, double v) { if (p.safeLow) return p.strict ? v == 1 : v <= 2; return p.strict ? v == 5 : v >= 4; }
    static String rankCategory(Object rank) { return OFFICERS.contains(String.valueOf(rank)) ? "Officers" : "Airmen"; }

    static Double num(Map<String, Object> r, String k) {
        Object x = r.get(k); if (x == null) return null; double v;
        if (x instanceof Number) v = ((Number) x).doubleValue();
        else { String s = x.toString().trim(); if (s.isEmpty()) return null; try { v = Double.parseDouble(s); } catch (Exception e) { return null; } }
        return (v >= 1 && v <= 5 && Math.floor(v) == v) ? v : null;
    }
    static String str(Map<String, Object> r, String k) { Object x = r.get(k); return x == null ? null : x.toString(); }

    static Map<String, Object> catBlock(List<Map<String, Object>> rows, String key, String[] options) {
        int n = rows.size(); List<Object> items = new ArrayList<>();
        for (String o : options) {
            int c = 0; for (Map<String, Object> r : rows) if (o.equals(str(r, key))) c++;
            items.add(m("label", o, "count", (double) c, "pct", n > 0 ? (double) c / n : 0.0));
        }
        return m("key", key, "n", (double) n, "items", items);
    }

    /** one 1-5 statement: people per answer, and the share of answers 4-5 (high) or 1-2 */
    static Map<String, Object> scaleItem(List<Map<String, Object>> rows, String id, String label, String shrt, boolean high) {
        int[] dist = new int[5]; for (Map<String, Object> r : rows) { Double v = num(r, id); if (v != null) dist[v.intValue() - 1]++; }
        int n = dist[0] + dist[1] + dist[2] + dist[3] + dist[4], k = high ? dist[3] + dist[4] : dist[0] + dist[1];
        return m("id", id, "label", label, "short", shrt, "n", (double) n, "dist", dist, "share", n > 0 ? (double) k / n : 0.0);
    }

    public static Map<String, Object> analyze(List<Map<String, Object>> rowsAll, String rankGroup, String command, int days, long now) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> r : rowsAll) {
            if (rankGroup != null && !rankGroup.equals("all") && !rankCategory(r.get("rank")).equals(rankGroup)) continue;
            if (command != null && !command.equals("all") && !command.equals(str(r, "command"))) continue;
            if (days > 0) { long t = Engine.parseTime(str(r, "timestamp")); if (t != Long.MIN_VALUE && now - t > days * 86400000L) continue; }
            rows.add(r);
        }
        int n = rows.size();
        Map<String, Object> out = m("n", (double) n, "nTotal", (double) rowsAll.size());
        if (n == 0) return out;

        List<Map<String, Object>> rg = new ArrayList<>(); for (Map<String, Object> r : rows) rg.add(m("g", rankCategory(r.get("rank"))));
        out.put("demographics", m("q1", catBlock(rows, "q1", O_Q1), "q2", catBlock(rows, "q2", O_Q2), "q3", catBlock(rows, "q3", O_Q3), "q4", catBlock(rows, "q4", O_Q4),
                "q5", catBlock(rows, "q5", O_Q5), "command", catBlock(rows, "command", O_CMD), "rankGroup", catBlock(rg, "g", new String[]{"Officers", "Airmen"})));
        List<Object> q6 = new ArrayList<>(); for (int i = 0; i < Q6.length; i++) q6.add(scaleItem(rows, Q6[i], Q6_LABEL[i], Q6_SHORT[i], true));
        out.put("q6", m("items", q6));
        List<Object> q17 = new ArrayList<>(); for (int i = 0; i < Q17.length; i++) q17.add(scaleItem(rows, Q17[i], Q17_LABEL[i], Q17_SHORT[i], false));
        out.put("q17", m("items", q17));
        List<Object> habits = new ArrayList<>();
        for (Pair p : PAIRS) {
            int[] distIn = new int[5], distOut = new int[5]; int mm = 0, safeIn = 0, safeOut = 0;
            for (Map<String, Object> r : rows) {
                Double a = num(r, p.in), b = num(r, p.out); if (a == null || b == null) continue;
                mm++; distIn[a.intValue() - 1]++; distOut[b.intValue() - 1]++;
                if (isCompliant(p, a)) safeIn++; if (isCompliant(p, b)) safeOut++;
            }
            habits.add(m("key", p.key, "label", p.label, "inside", p.in, "outside", p.out, "safeLow", p.safeLow, "n", (double) mm, "distIn", distIn, "distOut", distOut,
                    "safeIn", mm > 0 ? (double) safeIn / mm : 0.0, "safeOut", mm > 0 ? (double) safeOut / mm : 0.0));
        }
        out.put("habits", habits);
        out.put("q18", catBlock(rows, "q18", O_Q18));
        List<Object> q19 = new ArrayList<>();
        for (String l : O_Q19) { int c = 0; for (Map<String, Object> r : rows) { Object v = r.get("q19"); if (v instanceof List && ((List<?>) v).contains(l)) c++; } q19.add(m("label", l, "count", (double) c, "pct", (double) c / n)); }
        out.put("q19", m("n", (double) n, "items", q19));
        return out;
    }
}
