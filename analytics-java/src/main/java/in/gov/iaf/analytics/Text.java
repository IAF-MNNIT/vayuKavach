package in.gov.iaf.analytics;

import java.util.*;
import static in.gov.iaf.analytics.Json.m;

/** Dictionary-based text analytics (no AI/ML). Port of engine/text.js */
public final class Text {
    private Text() {}
    static final String[][] THEMES = {
        {"Distraction / mobile phone", "phone", "mobile", "call", "text", "distract", "navigation", "whatsapp", "earphone"},
        {"Speeding", "speed", "fast", "overspeed", "racing", "race"},
        {"Alcohol", "alcohol", "drunk", "drink", "liquor", "intoxicat"},
        {"Fatigue / night driving", "tired", "sleep", "fatigue", "drowsy", "exhaust", "night"},
        {"Road infrastructure", "pothole", "road", "bend", "narrow", "construction", "divider", "signage", "sign", "light", "dark", "unlit", "speedbreaker", "breaker"},
        {"Stray animals", "cattle", "cow", "dog", "animal", "stray", "buffalo"},
        {"Weak enforcement", "police", "enforcement", "challan", "fine", "penalt", "checking"},
        {"Weather / visibility", "fog", "rain", "dust", "visib", "wet", "mist", "smog"},
        {"Vehicle condition", "brake", "tyre", "tire", "maintenance", "headlight", "servic"},
        {"Pedestrians", "pedestrian", "crossing", "footpath", "walker"},
        {"Helmet / seat-belt", "helmet", "belt", "seatbelt"},
        {"Overtaking / lane discipline", "overtak", "lane", "wrong", "cutting", "zigzag"},
        {"Heavy vehicles", "truck", "bus", "heavy", "tractor", "dumper"},
        {"Time pressure / leave travel", "hurry", "late", "rush", "leave", "deadline", "pressure"},
        {"Inexperience / training", "training", "skill", "learner", "inexperien", "licence", "license", "young"},
    };
    static final Set<String> STOP = new HashSet<>(Arrays.asList("the", "and", "for", "are", "that", "this", "with", "from", "have", "has", "was", "were", "they", "their", "there", "which", "what", "when", "while", "will", "would", "should", "could", "into", "also", "more", "most", "very", "many", "much", "some", "such", "than", "then", "them", "these", "those", "being", "been", "because", "about", "other", "only", "even", "like", "just", "over", "outside", "inside", "campus", "accident", "accidents", "road", "roads", "increasing", "increase", "people", "reason", "reasons", "driving", "drivers", "driver", "vehicle", "vehicles", "does", "make", "lack", "not", "any"));

    static List<String> tokens(String t) {
        List<String> out = new ArrayList<>();
        for (String p : (t == null ? "" : t).toLowerCase(Locale.ROOT).split("[^a-z]+")) if (p.length() >= 3) out.add(p);
        return out;
    }

    static List<Object> themes(List<String> texts) {
        int n = texts.size(); List<Map<String, Object>> res = new ArrayList<>();
        for (String[] th : THEMES) {
            int count = 0; List<Object> ex = new ArrayList<>();
            for (String t : texts) {
                boolean hit = false;
                for (String w : tokens(t)) { for (int k = 1; k < th.length; k++) if (w.startsWith(th[k])) { hit = true; break; } if (hit) break; }
                if (hit) { count++; if (ex.size() < 2) ex.add(t); }
            }
            if (count > 0) res.add(m("theme", th[0], "count", (double) count, "pct", n > 0 ? (double) count / n : 0.0, "examples", ex));
        }
        res.sort((a, b) -> {
            int c = Double.compare((Double) b.get("count"), (Double) a.get("count"));
            return c != 0 ? c : ((String) a.get("theme")).compareTo((String) b.get("theme"));
        });
        return new ArrayList<>(res);
    }

    static List<Object> topTerms(List<String> texts, int k) {
        Map<String, Integer> df = new HashMap<>();
        for (String t : texts) {
            Set<String> seen = new HashSet<>();
            for (String w : tokens(t)) { if (w.length() < 4 || STOP.contains(w) || seen.contains(w)) continue; seen.add(w); df.merge(w, 1, Integer::sum); }
        }
        List<Map.Entry<String, Integer>> arr = new ArrayList<>(df.entrySet());
        arr.sort((a, b) -> a.getValue().equals(b.getValue()) ? a.getKey().compareTo(b.getKey()) : b.getValue() - a.getValue());
        List<Object> out = new ArrayList<>();
        for (int i = 0; i < Math.min(k, arr.size()); i++) out.add(m("term", arr.get(i).getKey(), "count", (double) arr.get(i).getValue()));
        return out;
    }
}
