package com.micampus.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Cliente ligero de Moodle REST para consultar notas, boletines y entregas del Campus IOC.
 */
@Service
public class MoodleIocService {

    private static final String MOODLE_REST_URL = "https://ioc.xtec.cat/campus/webservice/rest/server.php";
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd")
            .withZone(ZoneId.systemDefault());

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public JsonNode call(String token, String wsFunction, Map<String, String> params)
            throws IOException, InterruptedException {
        Map<String, String> allParams = new LinkedHashMap<>();
        allParams.put("wstoken", token);
        allParams.put("wsfunction", wsFunction);
        allParams.put("moodlewsrestformat", "json");
        if (params != null) {
            allParams.putAll(params);
        }

        StringBuilder body = new StringBuilder();
        for (Map.Entry<String, String> entry : allParams.entrySet()) {
            if (body.length() > 0) body.append('&');
            body.append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8))
                .append('=')
                .append(URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8));
        }

        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(MOODLE_REST_URL))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
                .build();

        HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() >= 400) {
            throw new IOException("Moodle HTTP " + res.statusCode());
        }
        JsonNode json = mapper.readTree(res.body());
        if (json.has("exception")) {
            throw new IOException(json.path("message").asText(json.path("exception").asText("Error de Moodle")));
        }
        return json;
    }

    public String fetchGradesSummary(String token) {
        if (token == null || token.isBlank()) {
            return "⚠️ No hay token de Moodle configurado. Envía `/token TU_TOKEN` o sincroniza desde ioc-tracker.";
        }
        try {
            JsonNode info = call(token.trim(), "core_webservice_get_site_info", Map.of());
            String userid = info.path("userid").asText("");
            JsonNode courses = call(token.trim(), "core_enrol_get_users_courses", Map.of("userid", userid));

            List<JsonNode> courseList = new ArrayList<>();
            courses.forEach(courseList::add);
            int start = Math.max(0, courseList.size() - 6);

            List<String> blocks = new ArrayList<>();
            for (int i = start; i < courseList.size(); i++) {
                JsonNode c = courseList.get(i);
                String courseId = c.path("id").asText("");
                String courseName = c.path("shortname").asText(c.path("fullname").asText("IOC"));
                try {
                    JsonNode rep = call(token.trim(), "gradereport_user_get_grade_items",
                            Map.of("courseid", courseId, "userid", userid));
                    JsonNode items = rep.path("usergrades").path(0).path("gradeitems");
                    List<String> graded = new ArrayList<>();
                    for (JsonNode g : items) {
                        String itemName = stripHtml(g.path("itemname").asText(""));
                        JsonNode raw = g.path("graderaw");
                        if (!itemName.isBlank() && !raw.isNull() && !raw.isMissingNode()) {
                            String formatted = stripHtml(g.path("gradeformatted").asText(raw.asText("")));
                            graded.add("  • " + itemName + ": " + formatted);
                        }
                    }
                    if (!graded.isEmpty()) {
                        int gStart = Math.max(0, graded.size() - 3);
                        blocks.add("📘 *" + courseName + "*\n" + String.join("\n", graded.subList(gStart, graded.size())));
                    }
                } catch (Exception ignored) {
                }
            }
            return blocks.isEmpty()
                    ? "No se encontraron notas recientes en tus cursos activos."
                    : "📊 *Últimas notas en Moodle IOC:*\n\n" + String.join("\n\n", blocks);
        } catch (Exception e) {
            return "❌ Error consultando notas en Moodle: " + e.getMessage();
        }
    }

    public String fetchNewsSummary(String token) {
        if (token == null || token.isBlank()) {
            return "⚠️ No hay token de Moodle configurado. Envía `/token TU_TOKEN` o sincroniza desde ioc-tracker.";
        }
        try {
            JsonNode info = call(token.trim(), "core_webservice_get_site_info", Map.of());
            String userid = info.path("userid").asText("");
            JsonNode courses = call(token.trim(), "core_enrol_get_users_courses", Map.of("userid", userid));

            List<JsonNode> courseList = new ArrayList<>();
            courses.forEach(courseList::add);
            int start = Math.max(0, courseList.size() - 8);
            Map<String, String> params = new LinkedHashMap<>();
            int idx = 0;
            for (int i = start; i < courseList.size(); i++) {
                params.put("courseids[" + idx + "]", courseList.get(i).path("id").asText(""));
                idx++;
            }
            if (params.isEmpty()) return "No se encontraron cursos en Moodle.";

            JsonNode forums = call(token.trim(), "mod_forum_get_forums_by_courses", params);
            List<String> newsItems = new ArrayList<>();
            int forumCount = 0;
            for (JsonNode f : forums) {
                if (!"news".equals(f.path("type").asText(""))) continue;
                if (++forumCount > 5) break;
                try {
                    JsonNode res = call(token.trim(), "mod_forum_get_forum_discussions",
                            Map.of("forumid", f.path("id").asText(""), "perpage", "2"));
                    for (JsonNode d : res.path("discussions")) {
                        String subject = stripHtml(d.path("subject").asText(""));
                        String msg = stripHtml(d.path("message").asText(""));
                        if (msg.length() > 140) msg = msg.substring(0, 140) + "...";
                        newsItems.add("• *" + subject + "*\n  " + msg);
                    }
                } catch (Exception ignored) {
                }
            }
            if (newsItems.isEmpty()) {
                return "No hay avisos recientes en los foros de noticias.";
            }
            int limit = Math.min(6, newsItems.size());
            return "📢 *Últimos boletines / avisos IOC:*\n\n" + String.join("\n\n", newsItems.subList(0, limit));
        } catch (Exception e) {
            return "❌ Error consultando boletines en Moodle: " + e.getMessage();
        }
    }

    public String fetchTodosSummary(String token) {
        if (token == null || token.isBlank()) {
            return "";
        }
        try {
            long nowSec = (System.currentTimeMillis() / 1000L) - 86400L;
            JsonNode cal = call(token.trim(), "core_calendar_get_action_events_by_timesort",
                    Map.of("timesortfrom", String.valueOf(nowSec), "limitnum", "12"));
            JsonNode events = cal.path("events");
            if (!events.isArray() || events.isEmpty()) {
                return "✅ Sin entregas próximas en el calendario de Moodle.";
            }
            List<String> lines = new ArrayList<>();
            for (JsonNode ev : events) {
                long ts = ev.path("timesort").asLong(ev.path("timestart").asLong(0L)) * 1000L;
                String date = ts > 0 ? DATE_FMT.format(Instant.ofEpochMilli(ts)) : "Sin fecha";
                String course = ev.path("course").path("shortname").asText(
                        ev.path("course").path("fullname").asText("IOC"));
                lines.add("• " + date + " — *" + course + "*: " + stripHtml(ev.path("name").asText("")));
            }
            return "⏰ *Calendario Moodle IOC:*\n" + String.join("\n", lines);
        } catch (Exception e) {
            return "⚠️ No se pudo leer el calendario de Moodle: " + e.getMessage();
        }
    }

    private String stripHtml(String html) {
        if (html == null) return "";
        return html.replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
    }
}
