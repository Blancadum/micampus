package com.micampus.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.micampus.model.CampusConfig;
import com.micampus.model.GeneratedQuiz;
import com.micampus.model.Subject;
import com.micampus.repository.CampusStore;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/**
 * Conector con el bot personal de Telegram del usuario (creado con @BotFather).
 * Permite consultar entregas, asignaturas y hablar con la IA configurada desde el móvil.
 */
@Service
public class TelegramBotService {

    private final CampusStore store;
    private final AuthService authService;
    private final CalendarAndCoachService calendarAndCoachService;
    private final AiAssistantService aiAssistantService;
    private final AiAgentOrchestrator aiAgentOrchestrator;
    private final QuizService quizService;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    private final Map<String, Long> lastUpdateIdByOwner = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<String, List<String>> chatHistory = new java.util.concurrent.ConcurrentHashMap<>();

    public TelegramBotService(
            CampusStore store,
            AuthService authService,
            CalendarAndCoachService calendarAndCoachService,
            AiAssistantService aiAssistantService,
            AiAgentOrchestrator aiAgentOrchestrator,
            QuizService quizService) {
        this.store = store;
        this.authService = authService;
        this.calendarAndCoachService = calendarAndCoachService;
        this.aiAssistantService = aiAssistantService;
        this.aiAgentOrchestrator = aiAgentOrchestrator;
        this.quizService = quizService;
    }

    private CampusConfig resolveBotConfig(com.micampus.model.CampusDatabase db, String ownerId) {
        if (ownerId != null && !ownerId.isBlank() && !"global".equals(ownerId)) {
            return db.getUserConfigs().getOrDefault(ownerId, new CampusConfig());
        }
        return db.getConfig();
    }

    private record BotTarget(String ownerKey, String token, CampusConfig cfg) {}

    @Scheduled(fixedDelay = 3_000)
    public void pollUpdates() {
        List<BotTarget> activeBots = store.read(db -> {
            List<BotTarget> bots = new java.util.ArrayList<>();
            java.util.Set<String> seenTokens = new java.util.HashSet<>();
            for (Map.Entry<String, CampusConfig> entry : db.getUserConfigs().entrySet()) {
                collectBotTargets(entry.getKey(), entry.getValue(), seenTokens, bots);
            }
            collectBotTargets("global", db.getConfig(), seenTokens, bots);
            return bots;
        });

        for (BotTarget target : activeBots) {
            pollSingleBot(target.ownerKey(), target.token(), target.cfg());
        }
    }

    private void collectBotTargets(
            String ownerKey,
            CampusConfig cfg,
            java.util.Set<String> seenTokens,
            List<BotTarget> out
    ) {
        if (cfg == null || !cfg.isTelegramEnabled()) return;
        if (cfg.getTelegramBotToken() != null && !cfg.getTelegramBotToken().isBlank()) {
            String tok = cfg.getTelegramBotToken().trim();
            if (seenTokens.add(tok)) {
                out.add(new BotTarget(ownerKey, tok, cfg));
            }
        }
        if (cfg.getExtraTelegramBotTokens() != null) {
            for (String extra : cfg.getExtraTelegramBotTokens()) {
                if (extra != null && !extra.isBlank()) {
                    String tok = extra.trim();
                    if (seenTokens.add(tok)) {
                        out.add(new BotTarget(ownerKey, tok, cfg));
                    }
                }
            }
        }
    }

    private void pollSingleBot(String ownerKey, String token, CampusConfig cfg) {
        String offsetKey = ownerKey + ":" + token.substring(0, Math.min(12, token.length()));
        long lastUpdateId = lastUpdateIdByOwner.getOrDefault(offsetKey, 0L);
        String effectiveOwner = "global".equals(ownerKey) ? null : ownerKey;
        try {
            String url = "https://api.telegram.org/bot" + token + "/getUpdates?timeout=1&offset=" + (lastUpdateId + 1);
            HttpRequest req = HttpRequest.newBuilder().uri(URI.create(url)).timeout(Duration.ofSeconds(10)).GET().build();
            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 400) return;

            JsonNode root = mapper.readTree(res.body());
            if (!root.path("ok").asBoolean(false)) return;

            for (JsonNode update : root.path("result")) {
                long updateId = update.path("update_id").asLong(0);
                if (updateId > lastUpdateId) {
                    lastUpdateId = updateId;
                    lastUpdateIdByOwner.put(offsetKey, updateId);
                }

                JsonNode msg = update.path("message");
                if (msg.isMissingNode()) continue;

                String chatId = msg.path("chat").path("id").asText("");
                String text = msg.path("text").asText("").trim();
                if (chatId.isBlank() || text.isBlank()) continue;

                // Si el usuario aún no ha fijado chatId, lo guardamos automáticamente con /start
                String allowedChat = cfg.getTelegramChatId() != null ? cfg.getTelegramChatId().trim() : "";
                if (!allowedChat.isBlank() && !allowedChat.equals(chatId)) {
                    continue;
                }
                if (allowedChat.isBlank()) {
                    store.write(db -> resolveBotConfig(db, ownerKey).setTelegramChatId(chatId));
                    cfg.setTelegramChatId(chatId);
                }

                sendTypingAction(token, chatId);
                if (text.trim().toLowerCase().startsWith("/quiz")) {
                    handleQuizCommand(token, chatId, text.trim());
                    continue;
                }
                String reply = handleIncomingMessage(effectiveOwner, cfg, text, chatId);
                sendMessage(token, chatId, reply);
            }
        } catch (Exception ignored) {
            // Silencioso para no saturar logs si no hay red temporalmente
        }
    }

    @SuppressWarnings("unchecked")
    private String handleIncomingMessage(String ownerId, CampusConfig cfg, String text, String chatId) {
        String lower = text.toLowerCase();
        if (lower.startsWith("/start") || lower.startsWith("/ayuda") || lower.startsWith("/help")) {
            return """
                    🎓 MiCampus Bot conectado
                    Tu Chat ID es: %s

                    Comandos disponibles:
                    /entregas — Ver entregas urgentes y próximas
                    /notas — Ver tus notas sincronizadas desde IOC Tracker
                    /boletin — Info sobre tablones y avisos (en avisos_bot)
                    /soluciones — Ver fechas de publicación de soluciones de EACs
                    /asignaturas — Ver tus asignaturas
                    /plan — Generar plan de estudio con tu IA
                    /soul — Ver o cambiar el modo de Sensei (ej: /soul josep)
                    /agentes — Ver la plantilla de agentes IA
                    /auditar desp u1 — Auditar unidad contra PDF oficial
                    /glosario desp u1 — Extraer conceptos clave de la unidad
                    /agente <id> <asig> <unidad> | <pregunta> — Consultar a un agente
                    /nueva Asignatura | Título | YYYY-MM-DD — Crear entrega
                    /hecha Título — Marcar una entrega como completada
                    /limpiar — Reiniciar memoria de esta conversación

                    También puedes escribirme cualquier duda libremente (recuerdo el contexto del chat).
                    """.formatted(chatId);
        }

        String historyKey = (ownerId != null ? ownerId : "global") + ":" + chatId;
        if (lower.startsWith("/token")) {
            return "ℹ️ La sincronización con el IOC se hace automáticamente desde **IOC Tracker** (`ioc.82.70.94.32.sslip.io`). No necesitas introducir ningún token aquí.";
        }

        if (lower.startsWith("/notas")) {
            return buildSyncedGradesSummary(ownerId);
        }

        if (lower.startsWith("/boletin") || lower.startsWith("/avisos")) {
            return "📢 Los boletines, tablones y foros en vivo los gestiona **avisos_bot** desde IOC Tracker. Pregúntame aquí por tus entregas o notas sincronizadas.";
        }

        if (lower.startsWith("/limpiar")) {
            clearHistory(historyKey);
            return "🧹 Memoria del chat reiniciada.";
        }

        if (lower.equals("/soul") || lower.startsWith("/soul ") || lower.equals("/modo") || lower.startsWith("/modo ")
                || lower.equals("/perfil") || lower.startsWith("/perfil ")) {
            return handleSoulCommand(ownerId, cfg, text);
        }

        if (lower.startsWith("/hecha ")) {
            if (!cfg.isTelegramAllowActions()) {
                return "🔒 La creación/edición desde Telegram está desactivada en Ajustes.";
            }
            String needle = text.substring(7).trim().toLowerCase();
            if (needle.isBlank()) return "Uso: /hecha <parte del título de la entrega>";
            final String[] completedTitle = {null};
            store.write(db -> {
                for (com.micampus.model.TaskItem t : db.getTasks()) {
                    if (!authService.matchesOwner(t.getOwnerId(), ownerId)) continue;
                    if (!"done".equalsIgnoreCase(t.getStatus()) && t.getTitle() != null && t.getTitle().toLowerCase().contains(needle)) {
                        t.setStatus("done");
                        completedTitle[0] = t.getTitle();
                        break;
                    }
                }
            });
            return completedTitle[0] != null
                    ? "✅ Marcada como completada: " + completedTitle[0]
                    : "No encontré ninguna entrega pendiente que coincida con \"" + needle + "\".";
        }

        if (lower.startsWith("/nueva ")) {
            if (!cfg.isTelegramAllowActions()) {
                return "🔒 La creación/edición desde Telegram está desactivada en Ajustes.";
            }
            String raw = text.substring(7).trim();
            String[] parts = raw.split("\\|");
            if (parts.length < 2) {
                return "Uso: /nueva Asignatura | Título de la entrega | YYYY-MM-DD (fecha opcional)";
            }
            String subQuery = parts[0].trim().toLowerCase();
            String title = parts[1].trim();
            String dueDate = parts.length >= 3 ? parts[2].trim() : "";
            final String[] targetSubName = {"General"};
            store.write(db -> {
                List<Subject> userSubs = db.getSubjects().stream()
                        .filter(s -> authService.matchesOwner(s.getOwnerId(), ownerId))
                        .toList();
                String subId = userSubs.stream()
                        .filter(s -> s.getTitle() != null && s.getTitle().toLowerCase().contains(subQuery))
                        .map(s -> {
                            targetSubName[0] = s.getTitle();
                            return s.getId();
                        })
                        .findFirst()
                        .orElse(userSubs.isEmpty() ? "general" : userSubs.get(0).getId());
                com.micampus.model.TaskItem task = new com.micampus.model.TaskItem();
                task.setId(java.util.UUID.randomUUID().toString().substring(0, 8));
                task.setSubjectId(subId);
                task.setTitle(title);
                task.setDueDate(dueDate);
                task.setStatus("pending");
                if (ownerId != null && !ownerId.isBlank()) {
                    task.setOwnerId(ownerId);
                }
                db.getTasks().add(task);
            });
            return "📌 Entrega añadida en *" + targetSubName[0] + "*: " + title + (dueDate.isBlank() ? "" : " (" + dueDate + ")");
        }

        if (lower.startsWith("/asignaturas")) {
            List<Subject> subs = store.read(db -> db.getSubjects().stream()
                    .filter(s -> authService.matchesOwner(s.getOwnerId(), ownerId))
                    .toList());
            if (subs.isEmpty()) return "No tienes asignaturas creadas todavía.";
            StringBuilder sb = new StringBuilder("📚 *Tus asignaturas:*\n");
            for (Subject s : subs) {
                sb.append("• ").append(s.getIcon()).append(" *").append(s.getTitle()).append("*");
                if (s.getTeacher() != null && !s.getTeacher().isBlank()) {
                    sb.append(" (Tutor/a: ").append(s.getTeacher()).append(")");
                }
                sb.append("\n");
            }
            return sb.toString();
        }

        if (lower.startsWith("/soluciones")) {
            Map<String, Object> report = calendarAndCoachService.buildCoachReport();
            List<Map<String, Object>> solutions = (List<Map<String, Object>>) report.getOrDefault("solutionReleases", List.of());
            if (solutions.isEmpty()) {
                return "✅ No tienes publicaciones de soluciones pendientes por subir.";
            }
            StringBuilder sb = new StringBuilder("📘 **Publicación de Soluciones y Notas**\n\n");
            for (Map<String, Object> s : solutions) {
                long days = ((Number) s.getOrDefault("daysRemaining", 0L)).longValue();
                String sub = shortSubjectTag(String.valueOf(s.getOrDefault("subjectTitle", "")));
                String dateStr = shortDateTag(String.valueOf(s.getOrDefault("gradeDate", "")));
                String icon = days < 0 ? "✅" : days == 0 ? "🔔 HOY" : "📅";
                sb.append("**").append(sub).append("** ").append(s.get("title"))
                        .append(" — ").append(icon).append(" ").append(dateStr).append("\n");
            }
            return sb.toString();
        }

        if (lower.startsWith("/entregas") || lower.startsWith("/radar")) {
            Map<String, Object> report = calendarAndCoachService.buildCoachReport();
            StringBuilder sb = new StringBuilder("📅 **Radar de Entregas**\n");
            for (String key : List.of("overdue", "urgent", "upcoming")) {
                List<Map<String, Object>> items = (List<Map<String, Object>>) report.getOrDefault(key, List.of());
                if (items.isEmpty()) continue;
                String label = "overdue".equals(key) ? "🚨 Atrasadas" : "urgent".equals(key) ? "⏰ Urgentes" : "📌 Próximas";
                sb.append("\n**").append(label).append("**\n");
                for (Map<String, Object> it : items) {
                    String sub = shortSubjectTag(String.valueOf(it.getOrDefault("subjectTitle", "")));
                    String dateStr = shortDateTag(String.valueOf(it.getOrDefault("dueDate", "")));
                    sb.append("**").append(sub).append("** ").append(it.get("title"))
                            .append(" — 📅 ").append(dateStr).append("\n");
                }
            }
            return sb.toString();
        }

        if (lower.startsWith("/plan")) {
            try {
                return aiAssistantService.buildAiStudyPlan();
            } catch (Exception e) {
                return "⚠️ No tienes una IA conectada en MiCampus → ⚙️ Ajustes. Configúrala para generar planes desde Telegram.";
            }
        }

        if (lower.startsWith("/agentes")) {
            StringBuilder sb = new StringBuilder("🤖 *Plantilla de Agentes MiCampus:*\n");
            for (Map<String, Object> a : aiAgentOrchestrator.listAgents()) {
                sb.append("• `").append(a.get("id")).append("` (*").append(a.get("name")).append("*): ")
                        .append(a.get("role")).append("\n");
            }
            sb.append("\nEjemplo: `/auditar desp u2` o `/agente escritor desp u2 | Resume WildFly`");
            return sb.toString();
        }

        if (lower.startsWith("/auditar ") || lower.startsWith("/glosario ")) {
            boolean isGlossary = lower.startsWith("/glosario ");
            String[] parts = text.substring(isGlossary ? 10 : 9).trim().split("\\s+");
            if (parts.length < 2) {
                return "Uso: " + (isGlossary ? "/glosario" : "/auditar") + " <asignatura> <unidad> (ej. desp u2)";
            }
            try {
                Map<String, Object> res = aiAgentOrchestrator.runAgent(
                        isGlossary ? "glosario" : "auditor",
                        Map.of("subjectCode", parts[0], "unit", parts[1])
                );
                if ("ok".equals(res.get("aiStatus"))) {
                    return String.valueOf(res.get("answer"));
                }
                return "⚠️ Error ejecutando agente: " + res.getOrDefault("aiMessage", "IA no configurada");
            } catch (Exception e) {
                return "⚠️ Error: " + e.getMessage();
            }
        }

        if (lower.startsWith("/agente ")) {
            String body = text.substring(8).trim();
            int pipe = body.indexOf('|');
            String head = (pipe >= 0 ? body.substring(0, pipe) : body).trim();
            String question = (pipe >= 0 ? body.substring(pipe + 1) : "Resume los puntos clave.").trim();
            String[] tokens = head.split("\\s+");
            if (tokens.length == 0 || tokens[0].isBlank()) {
                return "Uso: /agente <id> [asignatura] [unidad] | <pregunta>";
            }
            String agentId = tokens[0];
            String defaultSub = store.read(db -> db.getSubjects().stream()
                    .findFirst()
                    .map(s -> s.getCode() != null && !s.getCode().isBlank() ? s.getCode() : s.getId())
                    .orElse(""));
            String subCode = tokens.length >= 2 ? tokens[1] : defaultSub;
            String unit = tokens.length >= 3 ? tokens[2] : "u1";
            try {
                Map<String, Object> res = aiAgentOrchestrator.chatWithAgent(
                        agentId,
                        subCode,
                        unit,
                        List.of(Map.of("role", "user", "content", question))
                );
                if ("ok".equals(res.get("aiStatus"))) {
                    return String.valueOf(res.get("answer"));
                }
                return "⚠️ Error en `" + agentId + "`: " + res.getOrDefault("aiMessage", "IA no configurada");
            } catch (Exception e) {
                return "⚠️ Error: " + e.getMessage();
            }
        }

        // Mensaje libre: si las acciones están activas y pide completar/crear entregas, ejecutarlas primero
        List<String> snapshot = loadHistory(historyKey);
        if (cfg.isTelegramAllowActions() && !text.startsWith("/")) {
            String actionReply = tryExecuteNaturalAction(ownerId, text, snapshot);
            if (actionReply != null && !actionReply.isBlank()) {
                appendHistory(historyKey, text, actionReply);
                return actionReply;
            }
        }

        // Mensaje libre: responder con la IA configurada + contexto del campus + memoria reciente
        try {
            String answer = aiAssistantService.askWithCampusContext(ownerId, text, snapshot);
            appendHistory(historyKey, text, answer.length() > 600 ? answer.substring(0, 600) + "..." : answer);
            return answer;
        } catch (Exception e) {
            System.err.println("[Telegram] Error IA en chat libre: " + e.getMessage());
            String provider = cfg.getAiProvider() != null ? cfg.getAiProvider().trim().toLowerCase() : "none";
            if (!"none".equals(provider) && !provider.isBlank()) {
                return "⚠️ Tuve un fallo momentáneo al consultar la IA. Prueba otra vez en unos segundos o usa /entregas o /asignaturas.";
            }
            return "👋 Recibido. Para charlar con tu IA desde Telegram, conecta Gemini, OpenAI, Claude, Ollama o una API compatible en MiCampus → ⚙️ Ajustes.\nUsa /entregas o /asignaturas para consultas rápidas sin IA.";
        }
    }

    private String tryExecuteNaturalAction(String ownerId, String text, List<String> recentHistory) {
        String norm = java.text.Normalizer.normalize(text.toLowerCase(), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        boolean looksLikeAction = norm.matches(".*\\b(entregu\\w*|entregad\\w*|hech[oa]s?|complet\\w*|marc\\w*|termin\\w*|acab\\w*|list[oa]s?|quit\\w*|borr\\w*|elimin\\w*|anad\\w*|crea\\w*|apunta\\w*|nueva|cambi\\w*|aplaz\\w*|pospon\\w*|muev\\w*|mover|pasa\\w*|fecha|nota|calific\\w*|reabr\\w*|pendiente|edita\\w*|actualiz\\w*|modific\\w*|pon\\w*|hazlo|cambialo|actualizalo|te lo he pedido)\\b.*");
        if (!looksLikeAction) return null;

        try {
            String context = store.read(db -> {
                Map<String, String> subNames = new java.util.HashMap<>();
                StringBuilder sb = new StringBuilder();
                sb.append("FECHA ACTUAL: ").append(java.time.LocalDate.now()).append("\n");
                sb.append("ASIGNATURAS:\n");
                for (Subject s : db.getSubjects()) {
                    if (!authService.matchesOwner(s.getOwnerId(), ownerId)) continue;
                    subNames.put(s.getId(), s.getTitle());
                    sb.append("- id=").append(s.getId()).append(" | ").append(s.getTitle()).append("\n");
                }
                sb.append("\nENTREGAS / TAREAS:\n");
                for (com.micampus.model.TaskItem t : db.getTasks()) {
                    if (!authService.matchesOwner(t.getOwnerId(), ownerId)) continue;
                    sb.append("- id=").append(t.getId())
                            .append(" | [").append(subNames.getOrDefault(t.getSubjectId(), "General")).append("] ")
                            .append(t.getTitle())
                            .append(" | status=").append(t.getStatus() != null ? t.getStatus() : "pending")
                            .append(" | fecha=").append(t.getDueDate() != null ? t.getDueDate() : "")
                            .append(t.getGrade() != null && !t.getGrade().isBlank() ? " | nota=" + t.getGrade() : "")
                            .append("\n");
                }
                sb.append("\nLECCIONES PENDIENTES (muestra):\n");
                db.getLessons().stream()
                        .filter(l -> authService.matchesOwner(l.getOwnerId(), ownerId) && !l.isCompleted())
                        .limit(35)
                        .forEach(l -> sb.append("- id=").append(l.getId())
                                .append(" | [").append(subNames.getOrDefault(l.getSubjectId(), "General")).append("] ")
                                .append(l.getUnit()).append(": ").append(l.getTitle()).append("\n"));
                return sb.toString();
            });

            String prompt = """
                    Analiza el mensaje del estudiante. Si pide modificar la base de datos del campus (marcar entregas/lecciones completadas, cambiar fechas, poner notas, cambiar estado, borrar o crear entregas), devuelve ÚNICAMENTE un JSON válido (sin markdown ni texto extra) con este formato:
                    {"completeTaskIds":["id1"],"deleteTaskIds":[],"updateTasks":[{"id":"id2","status":"","dueDate":"YYYY-MM-DD","grade":"","title":""}],"createTasks":[{"subjectId":"subId","title":"título","dueDate":"YYYY-MM-DD"}],"completeLessonIds":[]}
                    Reglas:
                    - En updateTasks incluye solo los campos que el usuario pida cambiar (deja "" en los demás).
                    - Usa status="done", "pending" o "in_progress" si pide cambiar el estado.
                    - Si NO es una petición de modificación (solo charla o pregunta), devuelve todas las listas vacías [].

                    """ + context + (recentHistory != null && !recentHistory.isEmpty() ? "\nHISTORIAL RECIENTE:\n" + String.join("\n", recentHistory) + "\n" : "") + "\nMENSAJE DEL ESTUDIANTE:\n" + text;

            String raw = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
            if (raw == null || raw.isBlank()) return null;
            int start = raw.indexOf('{');
            int end = raw.lastIndexOf('}');
            if (start < 0 || end <= start) return null;

            JsonNode root = mapper.readTree(raw.substring(start, end + 1));
            List<String> completeIds = new java.util.ArrayList<>();
            for (JsonNode n : root.path("completeTaskIds")) {
                String id = n.asText("").trim();
                if (!id.isEmpty()) completeIds.add(id);
            }
            List<String> deleteIds = new java.util.ArrayList<>();
            for (JsonNode n : root.path("deleteTaskIds")) {
                String id = n.asText("").trim();
                if (!id.isEmpty()) deleteIds.add(id);
            }
            List<Map<String, String>> updates = new java.util.ArrayList<>();
            for (JsonNode n : root.path("updateTasks")) {
                String id = n.path("id").asText("").trim();
                if (!id.isEmpty()) {
                    updates.add(Map.of(
                            "id", id,
                            "status", n.path("status").asText("").trim(),
                            "dueDate", n.path("dueDate").asText("").trim(),
                            "grade", n.path("grade").asText("").trim(),
                            "title", n.path("title").asText("").trim()
                    ));
                }
            }
            List<Map<String, String>> creates = new java.util.ArrayList<>();
            for (JsonNode n : root.path("createTasks")) {
                String title = n.path("title").asText("").trim();
                if (!title.isEmpty()) {
                    creates.add(Map.of(
                            "subjectId", n.path("subjectId").asText("").trim(),
                            "title", title,
                            "dueDate", n.path("dueDate").asText("").trim()
                    ));
                }
            }
            List<String> completeLessonIds = new java.util.ArrayList<>();
            for (JsonNode n : root.path("completeLessonIds")) {
                String id = n.asText("").trim();
                if (!id.isEmpty()) completeLessonIds.add(id);
            }
            if (completeIds.isEmpty() && deleteIds.isEmpty() && updates.isEmpty() && creates.isEmpty() && completeLessonIds.isEmpty()) {
                return null;
            }

            List<String> doneTitles = new java.util.ArrayList<>();
            List<String> updatedTitles = new java.util.ArrayList<>();
            List<String> deletedTitles = new java.util.ArrayList<>();
            List<String> createdTitles = new java.util.ArrayList<>();
            List<String> lessonTitles = new java.util.ArrayList<>();
            store.write(db -> {
                java.util.Iterator<com.micampus.model.TaskItem> it = db.getTasks().iterator();
                while (it.hasNext()) {
                    com.micampus.model.TaskItem t = it.next();
                    if (!authService.matchesOwner(t.getOwnerId(), ownerId)) continue;
                    if (deleteIds.contains(t.getId())) {
                        deletedTitles.add(t.getTitle());
                        it.remove();
                        continue;
                    }
                    if (completeIds.contains(t.getId()) && !"done".equalsIgnoreCase(t.getStatus())) {
                        t.setStatus("done");
                        doneTitles.add(t.getTitle());
                    }
                    for (Map<String, String> u : updates) {
                        if (!u.get("id").equals(t.getId())) continue;
                        boolean changed = false;
                        if (!u.get("status").isEmpty()) { t.setStatus(u.get("status")); changed = true; }
                        if (!u.get("dueDate").isEmpty()) { t.setDueDate(u.get("dueDate")); changed = true; }
                        if (!u.get("grade").isEmpty()) { t.setGrade(u.get("grade")); changed = true; }
                        if (!u.get("title").isEmpty()) { t.setTitle(u.get("title")); changed = true; }
                        if (changed) updatedTitles.add(t.getTitle());
                    }
                }
                for (Map<String, String> c : creates) {
                    com.micampus.model.TaskItem nt = new com.micampus.model.TaskItem();
                    nt.setId(java.util.UUID.randomUUID().toString().substring(0, 8));
                    nt.setOwnerId(ownerId);
                    nt.setSubjectId(c.get("subjectId"));
                    nt.setTitle(c.get("title"));
                    nt.setDueDate(c.get("dueDate"));
                    nt.setStatus("pending");
                    db.getTasks().add(nt);
                    createdTitles.add(nt.getTitle());
                }
                for (com.micampus.model.Lesson l : db.getLessons()) {
                    if (!authService.matchesOwner(l.getOwnerId(), ownerId)) continue;
                    if (completeLessonIds.contains(l.getId()) && !l.isCompleted()) {
                        l.setCompleted(true);
                        lessonTitles.add(l.getTitle());
                    }
                }
            });

            if (doneTitles.isEmpty() && updatedTitles.isEmpty() && deletedTitles.isEmpty() && createdTitles.isEmpty() && lessonTitles.isEmpty()) {
                return null;
            }
            StringBuilder reply = new StringBuilder();
            if (!doneTitles.isEmpty()) {
                reply.append("✅ **Marcadas como entregadas / completadas:**\n");
                for (String dt : doneTitles) reply.append("• ").append(dt).append("\n");
            }
            if (!updatedTitles.isEmpty()) {
                if (!reply.isEmpty()) reply.append("\n");
                reply.append("✏️ **Actualizadas en el campus:**\n");
                for (String ut : updatedTitles) reply.append("• ").append(ut).append("\n");
            }
            if (!createdTitles.isEmpty()) {
                if (!reply.isEmpty()) reply.append("\n");
                reply.append("📝 **Añadidas al campus:**\n");
                for (String ct : createdTitles) reply.append("• ").append(ct).append("\n");
            }
            if (!deletedTitles.isEmpty()) {
                if (!reply.isEmpty()) reply.append("\n");
                reply.append("🗑️ **Eliminadas del campus:**\n");
                for (String dt : deletedTitles) reply.append("• ").append(dt).append("\n");
            }
            if (!lessonTitles.isEmpty()) {
                if (!reply.isEmpty()) reply.append("\n");
                reply.append("📚 **Lecciones completadas:**\n");
                for (String lt : lessonTitles) reply.append("• ").append(lt).append("\n");
            }
            return reply.toString().trim();
        } catch (Exception e) {
            System.err.println("[Telegram] Error ejecutando acción natural: " + e.getMessage());
            return null;
        }
    }

    public void sendToConfiguredChat(String text) {
        sendToConfiguredChat(null, text);
    }

    public void sendToConfiguredChat(String ownerId, String text) {
        CampusConfig cfg = store.read(db -> resolveBotConfig(db, ownerId));
        if (cfg == null || !cfg.isTelegramEnabled() || !cfg.isTelegramRemindersEnabled()) return;
        if (cfg.getTelegramBotToken() == null || cfg.getTelegramBotToken().isBlank()) return;
        if (cfg.getTelegramChatId() == null || cfg.getTelegramChatId().isBlank()) return;
        try {
            sendMessage(cfg.getTelegramBotToken().trim(), cfg.getTelegramChatId().trim(), text);
        } catch (Exception ignored) {
        }
    }

    public void sendTestMessage() throws IOException, InterruptedException {
        sendTestMessage(null);
    }

    public void sendTestMessage(String ownerId) throws IOException, InterruptedException {
        CampusConfig cfg = store.read(db -> resolveBotConfig(db, ownerId));
        if (cfg == null || cfg.getTelegramBotToken() == null || cfg.getTelegramBotToken().isBlank()) {
            throw new IllegalStateException("Introduce primero el Token de @BotFather.");
        }
        if (cfg.getTelegramChatId() == null || cfg.getTelegramChatId().isBlank()) {
            throw new IllegalStateException("Falta el Chat ID. Envía /start a tu bot en Telegram para detectarlo automáticamente.");
        }
        sendMessage(cfg.getTelegramBotToken().trim(), cfg.getTelegramChatId().trim(), "✅ ¡Conexión correcta! Tu bot de MiCampus ya está listo en tu móvil.");
    }

    private void sendTypingAction(String token, String chatId) {
        try {
            String url = "https://api.telegram.org/bot" + token + "/sendChatAction";
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(Map.of("chat_id", chatId, "action", "typing"))))
                    .build();
            httpClient.send(req, HttpResponse.BodyHandlers.discarding());
        } catch (Exception ignored) {
        }
    }

    private void sendMessage(String token, String chatId, String text) throws IOException, InterruptedException {
        String url = "https://api.telegram.org/bot" + token + "/sendMessage";
        String remaining = text != null ? text : "";
        while (!remaining.isEmpty()) {
            String chunk = remaining.length() > 3800 ? remaining.substring(0, 3800) : remaining;
            remaining = remaining.length() > 3800 ? remaining.substring(3800) : "";

            String htmlChunk = markdownToTelegramHtml(chunk);
            HttpResponse<String> res = postSendMessage(url, Map.of(
                    "chat_id", chatId,
                    "text", htmlChunk,
                    "parse_mode", "HTML"
            ));
            if (res.statusCode() >= 400) {
                // Fallback a texto plano si algún carácter HTML no cuadrara
                res = postSendMessage(url, Map.of("chat_id", chatId, "text", chunk));
                if (res.statusCode() >= 400) {
                    throw new IOException("Error Telegram (" + res.statusCode() + "): " + res.body());
                }
            }
        }
    }

    private HttpResponse<String> postSendMessage(String url, Map<String, Object> body)
            throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
    }

    public String markdownToTelegramHtml(String md) {
        if (md == null) return "";

        // Proteger bloques de código ```...``` y código inline `...` antes de procesar negritas/cursivas
        List<String> placeholders = new java.util.ArrayList<>();
        java.util.regex.Matcher fenced = java.util.regex.Pattern
                .compile("```(?:[a-zA-Z0-9_-]+)?\\R?([\\s\\S]*?)```")
                .matcher(md);
        StringBuilder sb = new StringBuilder();
        while (fenced.find()) {
            String code = escapeHtml(fenced.group(1).stripTrailing());
            String token = "\u0000CODE" + placeholders.size() + "\u0000";
            placeholders.add("<pre><code>" + code + "</code></pre>");
            fenced.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(token));
        }
        fenced.appendTail(sb);

        java.util.regex.Matcher inline = java.util.regex.Pattern
                .compile("`([^`\\n]+)`")
                .matcher(sb.toString());
        sb = new StringBuilder();
        while (inline.find()) {
            String code = escapeHtml(inline.group(1));
            String token = "\u0000CODE" + placeholders.size() + "\u0000";
            placeholders.add("<code>" + code + "</code>");
            inline.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(token));
        }
        inline.appendTail(sb);

        String s = escapeHtml(sb.toString());

        // Encabezados Markdown (### Título) -> negrita
        s = s.replaceAll("(?m)^#{1,6}\\s+(.+)$", "<b>$1</b>");
        // Viñetas de lista (* o - al inicio) -> punto limpio
        s = s.replaceAll("(?m)^\\s*[*-]\\s+", "• ");
        // Enlaces [texto](url)
        s = s.replaceAll("\\[([^\\]]+)\\]\\((https?://[^)\\s]+)\\)", "<a href=\"$2\">$1</a>");
        // Negrita **...** y __...__
        s = s.replaceAll("\\*\\*(.+?)\\*\\*", "<b>$1</b>");
        s = s.replaceAll("__(.+?)__", "<b>$1</b>");
        // Cursiva *...* (sin cruzar saltos de línea)
        s = s.replaceAll("\\*([^\\n*]+?)\\*", "<i>$1</i>");

        for (int i = 0; i < placeholders.size(); i++) {
            s = s.replace("\u0000CODE" + i + "\u0000", placeholders.get(i));
        }
        return s;
    }

    private String buildSyncedGradesSummary(String ownerId) {
        return store.read(db -> {
            StringBuilder sb = new StringBuilder("🏆 **Notas sincronizadas desde IOC Tracker**\n\n");
            boolean any = false;
            for (Subject s : db.getSubjects()) {
                if (!authService.matchesOwner(s.getOwnerId(), ownerId)) continue;
                String tag = shortSubjectTag(s.getTitle());
                if ("SECR".equals(tag)) continue;
                List<String> lines = new java.util.ArrayList<>();
                double sumW = 0, sumWeights = 0, sumSimple = 0;
                int count = 0;
                for (com.micampus.model.TaskItem t : db.getTasks()) {
                    if (!authService.matchesOwner(t.getOwnerId(), ownerId)) continue;
                    if (!s.getId().equals(t.getSubjectId())) continue;
                    String g = t.getGrade() != null ? t.getGrade().trim() : "";
                    if (g.isEmpty() || "-".equals(g)) continue;
                    lines.add("**" + tag + "** " + t.getTitle() + " — 🏆 " + g);
                    String tLow = t.getTitle() != null ? t.getTitle().toLowerCase() : "";
                    if (!tLow.contains("paf")) {
                        try {
                            double val = Double.parseDouble(g.replace(",", "."));
                            sumSimple += val;
                            count++;
                            if (t.getWeight() > 0) {
                                sumW += val * t.getWeight();
                                sumWeights += t.getWeight();
                            }
                        } catch (NumberFormatException ignored) {
                        }
                    }
                }
                if (!lines.isEmpty()) {
                    any = true;
                    String avgStr = count > 0
                            ? String.format(java.util.Locale.forLanguageTag("es-ES"), "%.2f", sumWeights > 0 ? (sumW / sumWeights) : (sumSimple / count))
                            : "-";
                    sb.append("📚 **").append(tag).append("** (provisional AC: **").append(avgStr).append("**)\n");
                    for (String l : lines) sb.append("• ").append(l).append("\n");
                    sb.append("\n");
                }
            }
            if (!any) {
                return "Aún no hay notas sincronizadas desde IOC Tracker en tu espacio.";
            }
            return sb.toString().trim();
        });
    }

    @SuppressWarnings("unchecked")
    private List<String> loadHistory(String historyKey) {
        List<String> cached = chatHistory.get(historyKey);
        if (cached != null) {
            synchronized (cached) {
                return new java.util.ArrayList<>(cached);
            }
        }
        List<String> loaded = store.read(db -> {
            Object raw = db.getProgress().get("tg_chat_history:" + historyKey);
            if (raw instanceof List<?> list) {
                List<String> out = new java.util.ArrayList<>();
                for (Object item : list) out.add(String.valueOf(item));
                return out;
            }
            return new java.util.ArrayList<String>();
        });
        chatHistory.put(historyKey, loaded);
        return new java.util.ArrayList<>(loaded);
    }

    private void appendHistory(String historyKey, String userMsg, String botReply) {
        List<String> history = chatHistory.computeIfAbsent(historyKey, k -> loadHistory(historyKey));
        List<String> copy;
        synchronized (history) {
            history.add("Usuario: " + userMsg);
            history.add("Asistente: " + botReply);
            while (history.size() > 10) history.remove(0);
            copy = new java.util.ArrayList<>(history);
        }
        store.write(db -> db.getProgress().put("tg_chat_history:" + historyKey, copy));
    }

    private void clearHistory(String historyKey) {
        chatHistory.remove(historyKey);
        store.write(db -> db.getProgress().remove("tg_chat_history:" + historyKey));
    }

    private String shortSubjectTag(String title) {
        if (title == null || title.isBlank()) return "GEN";
        String lower = title.toLowerCase();
        if (lower.contains("despliegue")) return "DES";
        if (lower.contains("interfaz") || lower.contains("interfaces")) return "INT";
        if (lower.contains("entorno")) return "ENT";
        if (lower.contains("digitaliz")) return "DIG";
        if (lower.contains("itinerario") || lower.contains("empleab")) return "IPO";
        if (lower.contains("formaci")) return "FORM";
        if (lower.contains("secretar")) return "SECR";
        String clean = title.replaceAll("[^A-Za-z0-9]", "").toUpperCase();
        return clean.length() > 4 ? clean.substring(0, 4) : clean;
    }

    private String shortDateTag(String isoDate) {
        if (isoDate == null || isoDate.isBlank()) return "sin fecha";
        try {
            java.time.LocalDate d = java.time.LocalDate.parse(isoDate.trim());
            return d.format(java.time.format.DateTimeFormatter.ofPattern("d MMM", new java.util.Locale("es", "ES")));
        } catch (Exception e) {
            return isoDate;
        }
    }

    private String escapeHtml(String text) {
        return text
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;");
    }

    private void handleQuizCommand(String token, String chatId, String text) {
        try {
            String args = text.length() > 5 ? text.substring(5).trim() : "";
            String[] tokens = args.isEmpty() ? new String[0] : args.split("\\s+");
            String subQuery = tokens.length >= 1 ? tokens[0] : "";
            String unitQuery = tokens.length >= 2 ? tokens[1] : "";

            GeneratedQuiz quiz = quizService.generateAndSaveQuiz(subQuery, unitQuery, "telegram", 3);
            sendMessage(token, chatId, "🧠 Guardado en tu campus (" + quiz.getTitle() + "). ¡Aquí van las preguntas!");
            for (GeneratedQuiz.QuestionItem item : quiz.getQuestions()) {
                sendQuizPoll(token, chatId, item);
            }
        } catch (Exception e) {
            try {
                sendMessage(token, chatId, "⚠️ No pude generar el quiz: " + e.getMessage());
            } catch (Exception ignored) {
            }
        }
    }

    private void sendQuizPoll(String token, String chatId, GeneratedQuiz.QuestionItem item)
            throws IOException, InterruptedException {
        String url = "https://api.telegram.org/bot" + token + "/sendPoll";
        String question = item.getQuestion().length() > 295 ? item.getQuestion().substring(0, 295) : item.getQuestion();
        List<String> options = item.getOptions().stream()
                .limit(10)
                .map(o -> o.length() > 95 ? o.substring(0, 95) : o)
                .toList();
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("chat_id", chatId);
        body.put("question", question);
        body.put("options", options);
        body.put("type", "quiz");
        body.put("correct_option_id", Math.max(0, Math.min(item.getCorrectIndex(), options.size() - 1)));
        body.put("is_anonymous", false);
        if (item.getExplanation() != null && !item.getExplanation().isBlank()) {
            String exp = item.getExplanation();
            body.put("explanation", exp.length() > 195 ? exp.substring(0, 195) : exp);
        }
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build();
        HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() >= 400) {
            throw new IOException("Error Telegram sendPoll (" + res.statusCode() + "): " + res.body());
        }
    }

    private String handleSoulCommand(String ownerId, CampusConfig cfg, String text) {
        String[] parts = text.trim().split("\\s+", 3);
        if (parts.length == 1) {
            String current = cfg.getBotSoulProfile() != null ? cfg.getBotSoulProfile() : "default";
            String callMe = (cfg.getBotCallMe() != null && !cfg.getBotCallMe().isBlank()) ? cfg.getBotCallMe() : "(tu nombre)";
            String gender = cfg.getBotUserGender() != null ? cfg.getBotUserGender() : "neutro";
            return """
                    🎭 <b>Configuración de Sensei</b>
                    • <b>Perfil activo:</b> <code>%s</code>
                    • <b>Cómo te llama:</b> %s
                    • <b>Trato / género:</b> <code>%s</code>
                    • <b>Silencio nocturno:</b> %s (%s - %s)

                    <b>Cambiar modo:</b>
                    <code>/soul josep</code> | <code>/soul santiago_segura</code> | <code>/soul tdah</code> | <code>/soul neurodivergent</code> | <code>/soul strict_coach</code> | <code>/soul supportive</code> | <code>/soul minimalist</code> | <code>/soul default</code>

                    <b>Otros ajustes rápidos:</b>
                    • <code>/soul nombre Blanca</code> — cómo quieres que te llame
                    • <code>/soul trato femenino</code> / <code>masculino</code> / <code>neutro</code>
                    • <code>/soul silencio on</code> / <code>off</code> — activar/desactivar silencio
                    """.formatted(
                    escapeHtml(current),
                    escapeHtml(callMe),
                    escapeHtml(gender),
                    cfg.isBotQuietHoursEnabled() ? "ON" : "OFF",
                    escapeHtml(cfg.getBotQuietStart()),
                    escapeHtml(cfg.getBotQuietEnd()));
        }

        String arg1 = parts[1].trim().toLowerCase();
        if ("nombre".equals(arg1)) {
            if (parts.length < 3 || parts[2].isBlank()) {
                return "Uso: <code>/soul nombre TuNombre</code>";
            }
            String newName = parts[2].trim();
            updateBotConfigForOwner(ownerId, cfg.getTelegramBotToken(), target -> target.setBotCallMe(newName));
            return "✅ Perfecto, a partir de ahora te llamaré <b>" + escapeHtml(newName) + "</b>.";
        }

        if ("silencio".equals(arg1)) {
            if (parts.length < 3) {
                return "Uso: <code>/soul silencio on</code> o <code>/soul silencio off</code>";
            }
            boolean enable = List.of("on", "si", "sí", "1", "true").contains(parts[2].trim().toLowerCase());
            updateBotConfigForOwner(ownerId, cfg.getTelegramBotToken(), target -> target.setBotQuietHoursEnabled(enable));
            return enable ? "🌙 Silencio nocturno activado." : "☀️ Silencio nocturno desactivado.";
        }

        if ("trato".equals(arg1) || "genero".equals(arg1) || "género".equals(arg1)) {
            if (parts.length < 3) {
                return "Uso: <code>/soul trato femenino</code>, <code>masculino</code> o <code>neutro</code>";
            }
            String raw = parts[2].trim().toLowerCase();
            String mapped = switch (raw) {
                case "femenino", "chica", "mujer", "ella", "f" -> "femenino";
                case "masculino", "chico", "hombre", "el", "él", "m" -> "masculino";
                default -> "neutro";
            };
            updateBotConfigForOwner(ownerId, cfg.getTelegramBotToken(), target -> target.setBotUserGender(mapped));
            return "✅ Trato actualizado a <b>" + escapeHtml(mapped) + "</b>.";
        }

        if (!AiAssistantService.SOUL_PROFILES.contains(arg1)) {
            return "⚠️ Perfil no reconocido: <code>" + escapeHtml(arg1)
                    + "</code>\nDisponibles: <code>" + String.join("</code>, <code>", AiAssistantService.SOUL_PROFILES) + "</code>";
        }

        String soulMd = aiAssistantService.getBuiltInSoulMarkdown(arg1);
        updateBotConfigForOwner(ownerId, cfg.getTelegramBotToken(), target -> {
            target.setBotSoulProfile(arg1);
            target.setBotSoulMarkdown(soulMd);
        });
        return "🎭 Perfil de Sensei cambiado a <b>" + escapeHtml(arg1) + "</b>. ¡Escríbeme algo para probarlo!";
    }

    private void updateBotConfigForOwner(String ownerId, String botToken, java.util.function.Consumer<CampusConfig> mutator) {
        store.write(db -> {
            if (ownerId != null && !ownerId.isBlank() && !"global".equals(ownerId)) {
                CampusConfig userCfg = db.getUserConfigs().get(ownerId);
                if (userCfg != null) {
                    mutator.accept(userCfg);
                }
            }
            CampusConfig globalCfg = db.getConfig();
            if (globalCfg != null && ("global".equals(ownerId) || "config-owner".equals(ownerId)
                    || (botToken != null && !botToken.isBlank() && botToken.equals(globalCfg.getTelegramBotToken())))) {
                mutator.accept(globalCfg);
            }
        });
    }
}
