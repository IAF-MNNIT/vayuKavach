package in.gov.iaf.analytics;

import java.util.*;
import static in.gov.iaf.analytics.Json.m;

/** Plain-English insight generator. 1:1 port of mobile-app/src/engine/insights.js */
public final class Insights {
    private Insights() {}

    // ---------- formatting ----------
    static boolean fin(double x) { return !Double.isNaN(x) && !Double.isInfinite(x); }
    static String fx(double x, int d) {
        if (!fin(x)) return "n/a";
        double f = Math.pow(10, d); double r = Math.round(x * f) / f; if (r == 0) r = 0.0;
        return String.format(Locale.US, "%." + d + "f", r);
    }
    static String pc(double x) { return !fin(x) ? "n/a" : Math.round(x * 100) + "%"; }
    static String fp(double p) { if (!fin(p)) return "p = n/a"; return p < 0.001 ? "p < 0.001" : "p = " + fx(p, 3); }
    static String sig(double p) {
        if (!fin(p)) return "not testable yet";
        if (p < 0.01) return "highly significant"; if (p < 0.05) return "statistically significant"; if (p < 0.10) return "marginally significant";
        return "not yet statistically significant";
    }
    static String eff(double r) { if (!fin(r)) return "unknown"; double a = Math.abs(r); if (a < 0.1) return "negligible"; if (a < 0.3) return "small"; if (a < 0.5) return "medium"; return "large"; }
    static String cons(double c) { return c >= 0.75 ? "strong agreement" : (c >= 0.6 ? "moderate agreement" : "divided opinion"); }
    static String alphaWord(double a) { return a >= 0.9 ? "excellent" : a >= 0.8 ? "good" : a >= 0.7 ? "acceptable" : a >= 0.6 ? "questionable" : "poor"; }
    static String lc(String s) { return s.toLowerCase(Locale.ROOT); }
    static String pad2(long v) { return String.format("%02d", v); }
    static String fmtClock(double h) { if (!fin(h)) return "n/a"; long mins = Math.round(h * 60) % 1440; return pad2(mins / 60) + ":" + pad2(mins % 60); }

    // ---------- access ----------
    @SuppressWarnings("unchecked") static Map<String, Object> M(Object o, String k) { return (Map<String, Object>) ((Map<String, Object>) o).get(k); }
    @SuppressWarnings("unchecked") static List<Object> Ls(Object o, String k) { return (List<Object>) ((Map<String, Object>) o).get(k); }
    @SuppressWarnings("unchecked") static Map<String, Object> At(List<Object> l, int i) { return (Map<String, Object>) l.get(i); }
    @SuppressWarnings("unchecked") static double D(Object o, String k) { Object v = ((Map<String, Object>) o).get(k); return v == null ? Double.NaN : ((Number) v).doubleValue(); }
    @SuppressWarnings("unchecked") static String S(Object o, String k) { Object v = ((Map<String, Object>) o).get(k); return v == null ? null : v.toString(); }
    static String I(double v) { return String.valueOf((long) v); }

    static void mk(List<Map<String, Object>> L, String id, String scope, String tone, double pr, String title, String body, String ev) {
        L.add(m("id", id, "scope", scope, "tone", tone, "priority", pr, "title", title, "body", body, "evidence", ev == null ? "" : ev));
    }
    static List<Map<String, Object>> sortIns(List<Map<String, Object>> L) {
        L.sort((x, y) -> { double c = D(y, "priority") - D(x, "priority"); if (c != 0) return c > 0 ? 1 : -1; return S(x, "id").compareTo(S(y, "id")); });
        return L;
    }

    public static List<Map<String, Object>> survey(Map<String, Object> s) {
        List<Map<String, Object>> L = new ArrayList<>();
        if (s == null || D(s, "n") == 0) { mk(L, "s-empty", "survey", "info", 1, "No survey responses yet", "Submit the first questionnaire to unlock survey analytics.", ""); return L; }
        double n = D(s, "n");
        if (n < 30) mk(L, "s-sample", "survey", "info", 20, "Small sample: treat results as directional",
                "Insights are based on " + I(n) + " responses. Any percentage shown carries a margin of error of about ±" + Math.round(D(s, "marginOfError") * 100) + " points at 95% confidence. Patterns marked \"significant\" passed formal tests despite the small sample.",
                "MoE = 1.96·√(0.25/n)");
        if (D(s, "unlicensedPct") > 0) mk(L, "s-licence", "survey", "critical", 95, "Unlicensed drivers in the sample",
                pc(D(s, "unlicensedPct")) + " of respondents (" + I(D(At(Ls(M(M(s, "demographics"), "q1"), "items"), 1), "count")) + " of " + I(n) + ") report that they do not hold a valid driving licence. This is a compliance gap in its own right.", "");

        Map<String, Object> q6 = M(s, "q6"); List<Object> it6 = Ls(q6, "items"), ord6 = Ls(q6, "order");
        Map<String, Object> top = At(it6, (int) ((Number) ord6.get(0)).doubleValue()), second = At(it6, (int) ((Number) ord6.get(1)).doubleValue());
        mk(L, "s-q6-top", "survey", "warning", 80, S(top, "short") + " is seen as the No. 1 behavioural cause",
                "Personnel rate \"" + S(top, "label") + "\" highest (mean " + fx(D(top, "mean"), 2) + "/5). " + pc(D(top, "t2b")) + " call it a major or very major cause (95% CI " + pc(D(top, "t2bLo")) + "–" + pc(D(top, "t2bHi")) + "), with " + cons(D(top, "consensus")) + ". " + S(second, "short") + " follows closely (mean " + fx(D(second, "mean"), 2) + ").",
                "Mean, top-2-box %, Wilson CI, Tastle–Wierman consensus = " + fx(D(top, "consensus"), 2));
        Map<String, Object> div = At(it6, 0); for (Object o : it6) if (D(o, "consensus") < D(div, "consensus")) div = At(it6, it6.indexOf(o));
        if (D(div, "consensus") < 0.7) mk(L, "s-q6-div", "survey", "info", 40, "Opinion is split on " + lc(S(div, "short")),
                "Responses on \"" + S(div, "label") + "\" are the most polarised of the 16 factors (consensus " + fx(D(div, "consensus"), 2) + " on a 0–1 scale, SD " + fx(D(div, "sd"), 2) + "). This may point to a training or awareness gap rather than a settled view.", "Tastle–Wierman consensus");
        Map<String, Object> low = At(it6, (int) ((Number) ord6.get(ord6.size() - 1)).doubleValue());
        mk(L, "s-q6-low", "survey", "info", 25, S(low, "short") + " is rated the weakest cause",
                "\"" + S(low, "label") + "\" receives the lowest mean (" + fx(D(low, "mean"), 2) + "/5); only " + pc(D(low, "t2b")) + " consider it major.", "");
        List<Object> tp = Ls(q6, "topPairs");
        if (!tp.isEmpty() && Math.abs(D(tp.get(0), "rho")) >= 0.5) {
            Object p = tp.get(0);
            mk(L, "s-q6-pair", "survey", "info", 30, S(p, "a") + " and " + lc(S(p, "b")) + " are perceived together",
                    "Personnel who rate " + lc(S(p, "a")) + " as a serious cause also tend to rate " + lc(S(p, "b")) + " as serious (Spearman ρ = " + fx(D(p, "rho"), 2) + ", " + fp(D(p, "p")) + "). A single combined awareness module could address both.", "Spearman rank correlation");
        }
        double alpha = D(q6, "alpha");
        if (fin(alpha)) mk(L, "s-alpha", "survey", "info", 10, "Behaviour scale reliability: " + alphaWord(alpha),
                "The 16 behavioural items form a " + alphaWord(alpha) + " scale (Cronbach α = " + fx(alpha, 2) + "), so the combined \"human-factor\" score is " + (alpha >= 0.7 ? "a reliable" : "only an indicative") + " summary.", "Cronbach α");

        Map<String, Object> q17 = M(s, "q17"); Map<String, Object> et = At(Ls(q17, "items"), (int) ((Number) Ls(q17, "order").get(0)).doubleValue());
        mk(L, "s-q17-top", "survey", "warning", 70, S(et, "short") + " is the most frequent environmental factor",
                pc(D(et, "t2b")) + " of personnel say \"" + lc(S(et, "label")) + "\" contributes to accidents always or most of the time when driving outside the campus (frequency score " + fx(D(et, "mean"), 2) + "/5).", "Reverse-coded frequency score (6 − response)");

        List<Object> gaps = new ArrayList<>(Ls(s, "campusGap"));
        gaps.sort((a, b) -> { double c = D(b, "gapPts") - D(a, "gapPts"); if (c != 0) return c > 0 ? 1 : -1; return S(a, "key").compareTo(S(b, "key")); });
        boolean anyGap = false;
        for (Object g : gaps) {
            if (D(g, "gapPts") < 0.1 || D(g, "n") < 3) continue; anyGap = true;
            String tone = D(g, "gapPts") >= 0.2 ? "critical" : "warning"; Map<String, Object> w = M(g, "wilcoxon"), mc = M(g, "mcnemar");
            mk(L, "s-gap-" + S(g, "key"), "survey", tone, 90 + Math.round(D(g, "gapPts") * 10), S(g, "label") + ": safety drops outside campus",
                    "Compliance falls from " + pc(D(g, "complianceIn")) + " inside campus to " + pc(D(g, "complianceOut")) + " outside (" + Math.round(D(g, "gapPts") * 100) + " points). " + I(D(mc, "lostOutside")) + " of " + I(D(g, "n")) + " personnel follow the safe practice inside but not outside, and " + I(D(mc, "gainedOutside")) + " show the reverse. The shift is " + sig(D(w, "p")) + " (" + fp(D(w, "p")) + ") with a " + eff(D(w, "r")) + " effect.",
                    "Wilcoxon signed-rank z = " + fx(D(w, "z"), 2) + ", r = " + fx(D(w, "r"), 2) + ", BH q = " + fx(D(w, "q"), 3) + "; exact McNemar " + fp(D(mc, "p")));
        }
        if (!anyGap) mk(L, "s-gap-none", "survey", "positive", 60, "Safety habits hold outside the campus",
                "No safety behaviour drops by 10 points or more between inside and outside campus. Discipline carries over well.", "Paired compliance comparison");

        Map<String, Object> ri = M(s, "riskIndex");
        if (ri != null && D(ri, "n") > 0) {
            Map<String, Object> seg = M(ri, "segments");
            mk(L, "s-risk", "survey", D(ri, "mean") >= 35 ? "warning" : "info", 75, "Personal Risk Index: " + Math.round(D(ri, "mean")) + "/100 outside vs " + Math.round(D(ri, "insideMean")) + "/100 inside",
                    "Combining helmet, pillion, phone, alcohol and fatigue habits, the average respondent scores " + fx(D(ri, "mean"), 1) + " outside campus versus " + fx(D(ri, "insideMean"), 1) + " inside (0 = safest). " + I(D(seg, "high")) + " respondent(s) fall in the high-risk band (50+), " + I(D(seg, "moderate")) + " moderate, " + I(D(seg, "low")) + " low. The inside-to-outside rise is " + sig(D(M(ri, "shift"), "p")) + " (" + fp(D(M(ri, "shift"), "p")) + ").",
                    "Composite of 5 reverse-scaled behaviours; Wilcoxon signed-rank");
            Map<String, Object> e2 = M(ri, "experienceTrend"); double rho = D(e2, "rho");
            if (fin(rho) && Math.abs(rho) >= 0.3) mk(L, "s-exp", "survey", rho < 0 ? "info" : "warning", 55,
                    rho < 0 ? "Risk falls with driving experience" : "Experienced drivers take more risks",
                    "There is a " + (Math.abs(rho) >= 0.5 ? "strong" : "moderate") + " " + (rho < 0 ? "negative" : "positive") + " link between years of driving and the risk index (ρ = " + fx(rho, 2) + ", " + fp(D(e2, "p")) + "). " + (rho < 0 ? "Newer drivers should be the priority audience for training." : "Complacency among veteran drivers may need attention."), "Spearman rank correlation");
            Map<String, Object> byAge = M(ri, "byAge"); List<Object> ag = new ArrayList<>();
            for (Object g : Ls(byAge, "groups")) if (D(g, "n") >= 2) ag.add(g);
            ag.sort((a, b) -> Double.compare(D(b, "median"), D(a, "median")));
            if (ag.size() >= 2) { Object g0 = ag.get(0), gl = ag.get(ag.size() - 1);
                mk(L, "s-age", "survey", "info", 50, "Age group " + S(g0, "label") + " carries the highest risk",
                        "Median risk index is " + fx(D(g0, "median"), 1) + " for ages " + S(g0, "label") + " compared with " + fx(D(gl, "median"), 1) + " for " + S(gl, "label") + ". Across all age groups the difference is " + sig(D(byAge, "p")) + " (Kruskal–Wallis H = " + fx(D(byAge, "h"), 2) + ", " + fp(D(byAge, "p")) + ").", "Kruskal–Wallis H, ε² = " + fx(D(byAge, "epsilon2"), 2)); }
            Map<String, Object> br = M(ri, "byRank");
            if (D(br, "nOfficers") >= 2 && D(br, "nAirmen") >= 2) mk(L, "s-rank", "survey", "info", 35, "Officers vs Airmen risk profile",
                    "Median risk index: Officers " + fx(D(br, "officers"), 1) + ", Airmen " + fx(D(br, "airmen"), 1) + ". The difference is " + sig(D(br, "p")) + " (" + fp(D(br, "p")) + ").", "Mann–Whitney U");
        }
        for (Object k : Ls(s, "knowingDoing")) {
            if (D(k, "aware") < 3 || D(k, "pct") < 0.25) continue;
            mk(L, "s-kd-" + S(k, "key"), "survey", D(k, "pct") >= 0.4 ? "critical" : "warning", 85, "Knowing–doing gap: " + lc(S(k, "label")),
                    I(D(k, "stillDo")) + " of the " + I(D(k, "aware")) + " personnel (" + pc(D(k, "pct")) + ", 95% CI " + pc(D(k, "ciLo")) + "–" + pc(D(k, "ciHi")) + ") who rate " + lc(S(k, "label")) + " as a major cause still do it themselves outside campus. Awareness alone is not changing behaviour, so enforcement or peer accountability is needed.", "Conditional proportion, Wilson CI");
        }
        Map<String, Object> sp = M(s, "selfVsPillion");
        if (sp != null && D(sp, "n") >= 3 && D(sp, "pillionMean") - D(sp, "selfMean") >= 0.3) mk(L, "s-pillion", "survey", "warning", 65, "Pillion riders are less protected than drivers",
                "Outside campus, drivers ensure helmet or seat-belt use for their pillion or co-passenger less consistently than for themselves (mean " + fx(D(sp, "pillionMean"), 2) + " vs " + fx(D(sp, "selfMean"), 2) + " on the 1 = Always scale; " + fp(D(sp, "p")) + ").", "Wilcoxon signed-rank Q8 vs Q10");
        Map<String, Object> at = M(s, "attribution");
        if (at != null && D(at, "n") >= 3) {
            boolean hf = D(at, "human") >= D(at, "environment");
            mk(L, "s-attr", "survey", "info", 45, hf ? "Personnel blame driver behaviour more than roads" : "Personnel blame roads more than drivers",
                    "Normalised attribution index: human factors " + pc(D(at, "human")) + " vs environmental factors " + pc(D(at, "environment")) + ". The difference is " + sig(D(at, "p")) + " (" + fp(D(at, "p")) + ").", "Paired Wilcoxon on 0–1 normalised indices");
        }
        Map<String, Object> q18 = M(s, "q18"); List<Object> i18 = new ArrayList<>(Ls(q18, "items"));
        i18.sort((a, b) -> Double.compare(D(b, "count"), D(a, "count"))); Object t18 = i18.get(0); Map<String, Object> gof = M(q18, "gof");
        mk(L, "s-q18", "survey", "info", 68, "\"" + S(t18, "label") + "\" chosen as the single biggest reason",
                pc(D(t18, "pct")) + " of respondents (" + I(D(t18, "count")) + " of " + I(n) + ") pick " + lc(S(t18, "label")) + " as the single biggest reason. The choices are " + (D(gof, "p") < 0.05 ? "clearly concentrated rather than evenly spread" : "fairly evenly spread with no clear consensus yet") + " (χ² = " + fx(D(gof, "chi2"), 2) + ", " + fp(D(gof, "p")) + ").", "Chi-square goodness-of-fit");
        Map<String, Object> q19 = M(s, "q19"); List<Object> i19 = Ls(q19, "items"), rk = Ls(q19, "ranking"), p19 = Ls(q19, "topPairs");
        Object m1 = i19.get((int) ((Number) rk.get(0)).doubleValue()), m2 = i19.get((int) ((Number) rk.get(1)).doubleValue());
        mk(L, "s-q19", "survey", "positive", 62, "Preferred fix: " + lc(S(m1, "label")),
                pc(D(m1, "pct")) + " of personnel select \"" + S(m1, "label") + "\", followed by \"" + S(m2, "label") + "\" (" + pc(D(m2, "pct")) + "). Respondents picked " + fx(D(q19, "avgSelected"), 1) + " measures on average." +
                        (!p19.isEmpty() ? " The most common combination is \"" + S(p19.get(0), "a") + "\" + \"" + S(p19.get(0), "b") + "\" (" + I(D(p19.get(0), "count")) + " respondents, lift " + fx(D(p19.get(0), "lift"), 2) + ")." : ""), "Endorsement rate, co-occurrence lift");
        Map<String, Object> q20 = M(s, "q20");
        if (q20 != null && !Ls(q20, "themes").isEmpty()) {
            List<Object> th = Ls(q20, "themes"); Object t0 = th.get(0);
            mk(L, "s-q20", "survey", "info", 42, "Open comments focus on " + lc(S(t0, "theme")),
                    I(D(t0, "count")) + " of " + I(D(q20, "n")) + " written comments (" + pc(D(t0, "pct")) + ") mention " + lc(S(t0, "theme")) + (th.size() > 1 ? ", followed by " + lc(S(th.get(1), "theme")) + " (" + I(D(th.get(1), "count")) + ")" : "") + ".", "Dictionary-based theme coding");
        }
        return sortIns(L);
    }

    public static List<Map<String, Object>> accident(Map<String, Object> a) {
        List<Map<String, Object>> L = new ArrayList<>();
        if (a == null || D(a, "n") == 0) { mk(L, "a-empty", "accident", "info", 1, "No accident reports yet", "Witness reports will appear here as soon as they are filed.", ""); return L; }
        double n = D(a, "n"); List<Object> sev = Ls(a, "severity"); double crit = D(sev.get(2), "count"), mod = D(sev.get(1), "count");
        mk(L, "a-total", "accident", crit > 0 ? "critical" : "warning", 88, I(n) + " accidents reported, " + I(crit) + " critical",
                "Witnesses have filed " + I(n) + " reports: " + I(D(sev.get(0), "count")) + " minor, " + I(mod) + " with moderate injury and " + I(crit) + " critical. " + pc(D(a, "injuryRate")) + " involved an injury. The severity-weighted harm score (EPDO) is " + fx(D(a, "epdoTotal"), 1) + ", or " + fx(D(a, "epdoMean"), 2) + " per incident.", "EPDO weights: Minor 1, Moderate 3.5, Critical 9.5");
        List<Object> hs = new ArrayList<>(); for (Object h : Ls(a, "hotspots")) if ("HIGH RISK".equals(S(h, "tag"))) hs.add(h);
        if (!hs.isEmpty()) { Object h = hs.get(0);
            mk(L, "a-hot", "accident", "critical", 92, S(h, "location") + " is a high-risk location",
                    I(D(h, "count")) + " of " + I(n) + " reports (" + pc(D(h, "share")) + ") come from " + S(h, "location") + (D(h, "critical") > 0 ? ", including " + I(D(h, "critical")) + " critical" : "") + ". If accidents were spread evenly across the " + I(D(a, "distinctLocations")) + " reported locations, a count this high would occur with probability " + fx(D(h, "poissonP"), 3) + "." + (hs.size() > 1 ? " " + (hs.size() - 1) + " other location(s) are also flagged high-risk." : ""), "Poisson upper-tail test vs uniform expectation"); }
        Map<String, Object> cc = M(a, "concentration");
        if (D(a, "distinctLocations") >= 3) mk(L, "a-conc", "accident", "info", 48, "Harm is concentrated in a few places",
                "The worst " + I(D(cc, "topLocations")) + " location(s) (top 20%) account for " + pc(D(cc, "shareOfIncidents")) + " of incidents and " + pc(D(cc, "shareOfEpdo")) + " of severity-weighted harm, so targeted engineering or policing there has outsized value.", "Pareto concentration on EPDO");
        Map<String, Object> t = M(a, "temporal"), pw = M(t, "peakWindow"), circ = M(t, "circular");
        mk(L, "a-time", "accident", "warning", 72, "Peak danger window: " + pad2((long) D(pw, "start")) + ":00–" + pad2((long) D(pw, "end")) + ":00",
                pc(D(pw, "share")) + " of accidents happen in this 3-hour window. The circular mean time of incidents is " + fmtClock(D(circ, "meanHour")) + ". Clustering in time is " + sig(D(circ, "p")) + " (Rayleigh " + fp(D(circ, "p")) + ", R = " + fx(D(circ, "R"), 2) + ").", "Circular statistics on time-of-day");
        if (D(t, "darkShare") > D(t, "darkExpectedShare") + 0.1) mk(L, "a-dark", "accident", "warning", 66, "Over-representation after dark",
                pc(D(t, "darkShare")) + " of incidents occur between 19:00 and 06:00, compared with " + pc(D(t, "darkExpectedShare")) + " expected if accidents were spread evenly across the day (" + fp(D(t, "darkP")) + ").", "One-sided binomial test");
        double wr = D(t, "weekendRateRatio");
        if (fin(wr) && wr >= 1.3) mk(L, "a-wkend", "accident", "warning", 58, "Weekends are riskier",
                "The daily accident rate on weekends is " + fx(wr, 2) + "× the weekday rate (" + I(D(t, "weekend")) + " accidents over 2 weekend days vs " + I(D(t, "weekday")) + " over 5 weekdays). This is consistent with leave and recreational travel.", "Rate ratio per day-type");
        Map<String, Object> ar = M(a, "adverseRisk");
        if (D(ar, "nAdverse") >= 1 && D(ar, "nClear") >= 1) mk(L, "a-adverse", "accident", D(ar, "rr") >= 1.5 ? "warning" : "info", 55, "Adverse conditions and injury",
                "In bad weather or on poor road surfaces, " + pc(D(ar, "riskExposed")) + " of accidents caused injury, compared with " + pc(D(ar, "riskUnexposed")) + " in clear, good conditions. The relative risk is " + fx(D(ar, "rr"), 2) + " (95% CI " + fx(D(ar, "lo"), 2) + "–" + fx(D(ar, "hi"), 2) + "; Fisher " + fp(D(ar, "p")) + ").", "Relative risk, Katz log CI, Fisher exact");
        List<Object> vts = new ArrayList<>(Ls(a, "vehicleType")); vts.sort((x, y) -> Double.compare(D(y, "count"), D(x, "count"))); Object vt = vts.get(0);
        Map<String, Object> sbv = M(a, "severityByVehicle");
        mk(L, "a-veh", "accident", "info", 46, S(vt, "label") + " involvement is most common",
                pc(D(vt, "pct")) + " of reports involve " + ("Both".equals(S(vt, "label")) ? "both IAF and civilian vehicles" : lc(S(vt, "label")) + "s") + ". Severity " + (D(sbv, "p") < 0.05 ? "differs significantly" : "does not differ significantly") + " by vehicle type (χ² " + fp(D(sbv, "p")) + ", Cramér V = " + fx(D(sbv, "cramersV"), 2) + ")" + (D(sbv, "lowExpectedPct") > 0.2 ? "; with this few reports, treat the test as indicative." : "."), "Chi-square test of independence");
        Object tw = Ls(a, "category").get(0);
        if (D(tw, "count") > 0) mk(L, "a-2w", "accident", D(tw, "pct") >= 0.4 ? "warning" : "info", 52, "Two-wheelers in " + pc(D(tw, "pct")) + " of accidents",
                I(D(tw, "count")) + " of " + I(n) + " reported accidents involve a two-wheeler (95% CI " + pc(D(tw, "ciLo")) + "–" + pc(D(tw, "ciHi")) + ").", "Wilson CI");
        Map<String, Object> tr = M(a, "trend"); double l30 = D(tr, "last30"), p30 = D(tr, "prev30");
        if (l30 != p30) mk(L, "a-trend", "accident", l30 > p30 ? "warning" : "positive", 60, l30 > p30 ? "Reports are rising" : "Reports are falling",
                I(l30) + " accident(s) in the last 30 days vs " + I(p30) + " in the 30 days before. The 6-month trend is " + (D(tr, "slope") >= 0 ? "+" : "") + fx(D(tr, "slope"), 2) + " accidents per month (" + fp(D(tr, "p")) + ").", "OLS regression on monthly counts");
        double dslc = D(tr, "daysSinceLastCritical");
        if (fin(dslc)) mk(L, "a-crit", "accident", dslc < 14 ? "critical" : "info", 50, I(dslc) + " days since the last critical accident",
                "On average, reports arrive every " + fx(D(tr, "meanGapDays"), 1) + " days.", "Inter-arrival times");
        Map<String, Object> rp = M(a, "reporting");
        mk(L, "a-report", "accident", "info", 20, "Reporting quality",
                pc(D(rp, "anonymousPct")) + " of witnesses reported anonymously, " + pc(D(rp, "withPhotoPct")) + " attached a photo, and the median delay between incident and report was " + fx(D(rp, "medianLagHours"), 1) + " h (" + pc(D(rp, "within24hPct")) + " within 24 h).", "");
        List<Object> th = Ls(a, "themes");
        if (!th.isEmpty()) mk(L, "a-theme", "accident", "info", 40, "Witness narratives mention " + lc(S(th.get(0), "theme")),
                I(D(th.get(0), "count")) + " of " + I(n) + " incident descriptions refer to " + lc(S(th.get(0), "theme")) + (th.size() > 1 ? "; " + lc(S(th.get(1), "theme")) + " appears in " + I(D(th.get(1), "count")) + "." : "."), "Dictionary-based theme coding");
        return sortIns(L);
    }

    public static List<Map<String, Object>> cross(Map<String, Object> s, Map<String, Object> a) {
        List<Map<String, Object>> L = new ArrayList<>();
        if (s == null || D(s, "n") == 0 || a == null || D(a, "n") == 0) return L;
        Object pot = Ls(M(s, "q17"), "items").get(0), potAcc = Ls(a, "road").get(2);
        double pt = D(pot, "t2b"), pa = D(potAcc, "pct");
        mk(L, "x-pothole", "overview", "info", 70, "Perception vs reality: potholes",
                pc(pt) + " of surveyed personnel say potholes contribute always or most of the time, and " + pc(pa) + " of witnessed accidents actually happened on damaged roads. " + (Math.abs(pt - pa) <= 0.15 ? "Perception matches field evidence." : (pt > pa ? "Personnel may over-estimate this factor compared with field evidence." : "Field evidence suggests this factor is under-estimated.")), "Survey Q17.1 vs accident road condition");
        Object fat = Ls(M(s, "q6"), "items").get(11);
        mk(L, "x-night", "overview", "info", 65, "Fatigue and night driving",
                pc(D(fat, "t2b")) + " of personnel rate fatigue as a major cause, while " + pc(D(M(a, "temporal"), "darkShare")) + " of reported accidents occurred between 19:00 and 06:00, when fatigue is most likely.", "Survey Q6.12 vs accident time-of-day");
        List<Object> q2 = Ls(M(M(s, "demographics"), "q2"), "items"); double tw = D(q2.get(0), "pct") + D(q2.get(2), "pct"); double ac = D(Ls(a, "category").get(0), "pct");
        mk(L, "x-2w", "overview", ac > tw ? "warning" : "info", 60, "Two-wheeler exposure vs accidents",
                pc(tw) + " of surveyed personnel ride a two-wheeler (alone or with a car), and two-wheelers appear in " + pc(ac) + " of accident reports. " + (ac > tw ? "Two-wheelers are over-represented relative to their use." : "Two-wheelers are not over-represented relative to their use."), "Exposure-adjusted comparison");
        return sortIns(L);
    }
}
