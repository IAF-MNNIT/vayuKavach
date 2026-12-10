package in.gov.iaf.analytics;

import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import static in.gov.iaf.analytics.Json.m;

/**
 * IAF Road-Safety Analytics Engine: command-line entry point.
 *
 * Usage:
 *   java -jar iaf-analytics.jar --surveys data/surveys.json --accidents data/accidents.json
 *        [--rank all|Officers|Airmen] [--command all|WAC|...] [--days 0|30|90] [--now 2026-11-30T09:00:00Z] [--pretty]
 *   java -jar iaf-analytics.jar --module mental|firing --schema mentalSchema.json --surveys s.json [--reports r.json] [--group all|Officer|...] [--days N]
 *
 * Reads raw JSON arrays and prints a structured insight JSON document to stdout.
 */
public final class Engine {
    public static final String VERSION = "1.1.0";
    private static final DateTimeFormatter ISO_MS = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    public static long parseTime(String s) {
        if (s == null || s.isEmpty()) return Long.MIN_VALUE;
        try { return Instant.parse(s).toEpochMilli(); } catch (Exception e) { /* try next */ }
        try { return OffsetDateTime.parse(s).toInstant().toEpochMilli(); } catch (Exception e) { /* try next */ }
        try { return LocalDateTime.parse(s).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); } catch (Exception e) { return Long.MIN_VALUE; }
    }
    public static String iso(long ms) { return ISO_MS.format(Instant.ofEpochMilli(ms)); }

    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> load(String path) throws Exception {
        if (path == null) return new ArrayList<>();
        Path p = Paths.get(path); if (!Files.exists(p)) return new ArrayList<>();
        String txt = new String(Files.readAllBytes(p), StandardCharsets.UTF_8).trim();
        if (txt.startsWith("﻿")) txt = txt.substring(1);
        if (txt.isEmpty()) return new ArrayList<>();
        Object o = Json.parse(txt); List<Map<String, Object>> out = new ArrayList<>();
        if (o instanceof List) for (Object x : (List<Object>) o) if (x instanceof Map) out.add((Map<String, Object>) x);
        return out;
    }

    public static Map<String, Object> analyze(List<Map<String, Object>> surveys, List<Map<String, Object>> accidents, String rank, String command, int days, long now) {
        Map<String, Object> s = SurveyAnalytics.analyze(surveys, rank, command, days, now);
        Map<String, Object> a = AccidentAnalytics.analyze(accidents, days, now);
        List<Map<String, Object>> si = Insights.survey(s), ai = Insights.accident(a), xi = Insights.cross(s, a);
        List<Map<String, Object>> all = new ArrayList<>(xi); all.addAll(si); all.addAll(ai); Insights.sortIns(all);
        return m("engine", "java", "version", VERSION, "generatedAt", iso(now),
                "filters", m("rankGroup", rank, "command", command, "days", (double) days, "now", (double) now),
                "survey", s, "accident", a,
                "insights", m("survey", new ArrayList<Object>(si), "accident", new ArrayList<Object>(ai), "cross", new ArrayList<Object>(xi),
                        "top", new ArrayList<Object>(all.subList(0, Math.min(6, all.size())))));
    }

    public static void main(String[] args) throws Exception {
        String surveys = null, accidents = null, rank = "all", command = "all", module = "road", schema = null, reports = null, group = "all"; int days = 0; long now = System.currentTimeMillis();
        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--surveys": surveys = args[++i]; break;
                case "--accidents": accidents = args[++i]; break;
                case "--rank": rank = args[++i]; break;
                case "--command": command = args[++i]; break;
                case "--days": days = Integer.parseInt(args[++i]); break;
                case "--module": module = args[++i]; break;
                case "--schema": schema = args[++i]; break;
                case "--reports": reports = args[++i]; break;
                case "--group": group = args[++i]; break;
                case "--now": now = parseTime(args[++i]); break;
                case "--version": System.out.println(VERSION); return;
                case "--help": System.out.println("java -jar iaf-analytics.jar --surveys <file> --accidents <file> [--rank all|Officers|Airmen] [--command all|WAC|...] [--days N] [--now ISO]"); return;
                default: break;
            }
        }
        long t0 = System.nanoTime();
        Map<String, Object> res;
        if ("road".equals(module)) res = analyze(load(surveys), load(accidents), rank, command, days, now);
        else {
            if (schema == null) throw new IllegalArgumentException("--schema is required for --module " + module);
            String txt = new String(Files.readAllBytes(Paths.get(schema)), StandardCharsets.UTF_8);
            if (txt.startsWith("﻿")) txt = txt.substring(1);
            @SuppressWarnings("unchecked") Map<String, Object> sch = (Map<String, Object>) Json.parse(txt.trim());
            res = Generic.analyzeModule(sch, load(surveys), load(reports), group, days, now, VERSION);
        }
        res.put("computeMs", (System.nanoTime() - t0) / 1e6);
        PrintStream out = new PrintStream(System.out, true, "UTF-8");
        out.print(Json.write(res));
        out.flush();
    }
}
