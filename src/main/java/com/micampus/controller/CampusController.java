package com.micampus.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.micampus.model.CampusConfig;
import com.micampus.model.CampusDatabase;
import com.micampus.model.GeneratedActivity;
import com.micampus.model.GeneratedQuiz;
import com.micampus.model.Lesson;
import com.micampus.model.Subject;
import com.micampus.model.SubjectGroup;
import com.micampus.model.TaskItem;
import com.micampus.model.UploadedFile;
import com.micampus.repository.CampusStore;
import com.micampus.service.AiAssistantService;
import com.micampus.service.AuthService;
import com.micampus.service.BackupService;
import com.micampus.service.NoteImporterService;
import com.micampus.service.PdfExportService;
import com.micampus.service.QuizService;
import com.micampus.service.SearchIndexService;
import com.micampus.service.TelegramBotService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

@RestController
@RequestMapping("/api")
public class CampusController {

    private final CampusStore store;
    private final SearchIndexService searchService;
    private final BackupService backupService;
    private final NoteImporterService noteImporterService;
    private final TelegramBotService telegramBotService;
    private final PdfExportService pdfExportService;
    private final AuthService authService;
    private final AiAssistantService aiAssistantService;
    private final QuizService quizService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public CampusController(CampusStore store, SearchIndexService searchService,
                            BackupService backupService, NoteImporterService noteImporterService,
                            TelegramBotService telegramBotService, PdfExportService pdfExportService,
                            AuthService authService, AiAssistantService aiAssistantService,
                            QuizService quizService) {
        this.store = store;
        this.searchService = searchService;
        this.backupService = backupService;
        this.noteImporterService = noteImporterService;
        this.telegramBotService = telegramBotService;
        this.pdfExportService = pdfExportService;
        this.authService = authService;
        this.aiAssistantService = aiAssistantService;
        this.quizService = quizService;
    }

    private CampusConfig resolveUserConfig(CampusDatabase db, String ownerId) {
        if (ownerId != null && !ownerId.isBlank()) {
            return db.getUserConfigs().getOrDefault(ownerId, new CampusConfig());
        }
        return db.getConfig();
    }

    private CampusConfig resolveOrCreateUserConfig(CampusDatabase db, String ownerId) {
        if (ownerId != null && !ownerId.isBlank()) {
            return db.getUserConfigs().computeIfAbsent(ownerId, k -> new CampusConfig());
        }
        return db.getConfig();
    }

    private static final String MASK = "••••••••";

    private boolean isNewSecret(String val) {
        return val != null && !val.isBlank() && !MASK.equals(val.trim());
    }

    private String maskSecret(String val) {
        return (val != null && !val.isBlank()) ? MASK : "";
    }

    private CampusConfig sanitizeConfigForClient(CampusConfig src) {
        if (src == null) return new CampusConfig();
        CampusConfig copy = objectMapper.convertValue(src, CampusConfig.class);
        copy.setGeminiApiKey(maskSecret(src.getGeminiApiKey()));
        copy.setOpenaiApiKey(maskSecret(src.getOpenaiApiKey()));
        copy.setAnthropicApiKey(maskSecret(src.getAnthropicApiKey()));
        copy.setCustomAiApiKey(maskSecret(src.getCustomAiApiKey()));
        copy.setTelegramBotToken(maskSecret(src.getTelegramBotToken()));
        copy.setEmailImapPassword(maskSecret(src.getEmailImapPassword()));
        copy.setAuthPassword("");
        if (copy.getAiFallbacks() != null) {
            copy.getAiFallbacks().forEach(fb -> {
                if (fb != null) fb.setApiKey(maskSecret(fb.getApiKey()));
            });
        }
        return copy;
    }

    @GetMapping("/campus")
    public Map<String, Object> getCampusState(HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        return store.read(db -> Map.of(
                "config", sanitizeConfigForClient(resolveUserConfig(db, ownerId)),
                "groups", db.getGroups().stream().filter(g -> authService.matchesOwner(g.getOwnerId(), ownerId)).toList(),
                "subjects", db.getSubjects().stream().filter(s -> authService.matchesOwner(s.getOwnerId(), ownerId)).toList(),
                "lessons", db.getLessons().stream().filter(l -> authService.matchesOwner(l.getOwnerId(), ownerId)).toList(),
                "tasks", db.getTasks().stream().filter(t -> authService.matchesOwner(t.getOwnerId(), ownerId)).toList(),
                "uploads", db.getUploads().stream().filter(u -> authService.matchesOwner(u.getOwnerId(), ownerId)).toList(),
                "quizzes", db.getQuizzes().stream().filter(q -> authService.matchesOwner(q.getOwnerId(), ownerId)).toList(),
                "generatedActivities", db.getGeneratedActivities().stream().filter(a -> authService.matchesOwner(a.getOwnerId(), ownerId)).toList()
        ));
    }

    @PutMapping("/config")
    public CampusConfig updateConfig(@RequestBody CampusConfig incoming, HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        store.write(db -> {
            CampusConfig cfg = resolveOrCreateUserConfig(db, ownerId);
            if (incoming.getUserName() != null) cfg.setUserName(incoming.getUserName());
            if (incoming.getCampusTitle() != null) cfg.setCampusTitle(incoming.getCampusTitle());
            if (incoming.getSubtitle() != null) cfg.setSubtitle(incoming.getSubtitle());
            if (incoming.getQuickLinks() != null) cfg.setQuickLinks(incoming.getQuickLinks());
            if (incoming.getOfficialLinks() != null) cfg.setOfficialLinks(incoming.getOfficialLinks());
            if (incoming.getSectionLinks() != null) cfg.setSectionLinks(incoming.getSectionLinks());
            if (incoming.getAiProvider() != null) cfg.setAiProvider(incoming.getAiProvider());
            if (incoming.getAiModel() != null) cfg.setAiModel(incoming.getAiModel());
            if (incoming.getAiIntensity() != null) cfg.setAiIntensity(incoming.getAiIntensity());
            if (isNewSecret(incoming.getGeminiApiKey())) cfg.setGeminiApiKey(incoming.getGeminiApiKey());
            if (isNewSecret(incoming.getOpenaiApiKey())) cfg.setOpenaiApiKey(incoming.getOpenaiApiKey());
            if (isNewSecret(incoming.getAnthropicApiKey())) cfg.setAnthropicApiKey(incoming.getAnthropicApiKey());
            if (incoming.getOllamaUrl() != null) cfg.setOllamaUrl(incoming.getOllamaUrl());
            if (incoming.getOllamaModel() != null) cfg.setOllamaModel(incoming.getOllamaModel());
            if (incoming.getCustomAiBaseUrl() != null) cfg.setCustomAiBaseUrl(incoming.getCustomAiBaseUrl());
            if (isNewSecret(incoming.getCustomAiApiKey())) cfg.setCustomAiApiKey(incoming.getCustomAiApiKey());
            if (incoming.getCustomAiModel() != null) cfg.setCustomAiModel(incoming.getCustomAiModel());
            if (isNewSecret(incoming.getTelegramBotToken())) cfg.setTelegramBotToken(incoming.getTelegramBotToken());
            if (incoming.getTelegramChatId() != null) cfg.setTelegramChatId(incoming.getTelegramChatId());
            if (incoming.getTelegramBotPrompt() != null) cfg.setTelegramBotPrompt(incoming.getTelegramBotPrompt());
            cfg.setTelegramRemindersEnabled(incoming.isTelegramRemindersEnabled());
            cfg.setTelegramAllowActions(incoming.isTelegramAllowActions());
            if (incoming.getBotCallMe() != null) cfg.setBotCallMe(incoming.getBotCallMe());
            if (incoming.getBotUserGender() != null) cfg.setBotUserGender(incoming.getBotUserGender());
            if (incoming.getBotSoulProfile() != null) cfg.setBotSoulProfile(incoming.getBotSoulProfile());
            if (incoming.getBotSoulMarkdown() != null) cfg.setBotSoulMarkdown(incoming.getBotSoulMarkdown());
            cfg.setBotQuietHoursEnabled(incoming.isBotQuietHoursEnabled());
            if (incoming.getBotQuietStart() != null) cfg.setBotQuietStart(incoming.getBotQuietStart());
            if (incoming.getBotQuietEnd() != null) cfg.setBotQuietEnd(incoming.getBotQuietEnd());
            cfg.setBotUrgentDaysBefore(incoming.getBotUrgentDaysBefore());
            cfg.setBotWeeklyDigestEnabled(incoming.isBotWeeklyDigestEnabled());
            if (incoming.getBotWeeklyDigestDay() != null) cfg.setBotWeeklyDigestDay(incoming.getBotWeeklyDigestDay());
            cfg.setBotWeeklyDigestHour(incoming.getBotWeeklyDigestHour());
            cfg.setBotNotifyGrades(incoming.isBotNotifyGrades());
            cfg.setEmailWatcherEnabled(incoming.isEmailWatcherEnabled());
            if (incoming.getEmailImapHost() != null) cfg.setEmailImapHost(incoming.getEmailImapHost());
            if (incoming.getEmailImapPort() > 0) cfg.setEmailImapPort(incoming.getEmailImapPort());
            if (incoming.getEmailImapUser() != null) cfg.setEmailImapUser(incoming.getEmailImapUser());
            if (isNewSecret(incoming.getEmailImapPassword())) {
                cfg.setEmailImapPassword(incoming.getEmailImapPassword());
            }
            if (incoming.getEmailKeywords() != null) cfg.setEmailKeywords(incoming.getEmailKeywords());
            if (incoming.getAiFallbacks() != null) {
                var existingFallbacks = cfg.getAiFallbacks();
                for (int i = 0; i < incoming.getAiFallbacks().size(); i++) {
                    var fb = incoming.getAiFallbacks().get(i);
                    if (fb != null && !isNewSecret(fb.getApiKey())
                            && existingFallbacks != null && i < existingFallbacks.size() && existingFallbacks.get(i) != null) {
                        fb.setApiKey(existingFallbacks.get(i).getApiKey());
                    }
                }
                cfg.setAiFallbacks(incoming.getAiFallbacks());
            }
            if (incoming.getAuthUsername() != null) cfg.setAuthUsername(incoming.getAuthUsername());
            if (isNewSecret(incoming.getAuthPassword())) {
                cfg.setAuthPassword(incoming.getAuthPassword());
            }
            cfg.setAuthEnabled(incoming.isAuthEnabled());
            if (incoming.getContactEmail() != null) cfg.setContactEmail(incoming.getContactEmail());
            cfg.setNewsletterEnabled(incoming.isNewsletterEnabled());
            cfg.setTelegramEnabled(incoming.isTelegramEnabled());
            cfg.setOnboardingCompleted(incoming.isOnboardingCompleted());
            if (ownerId != null && !ownerId.isBlank()) {
                db.getUserConfigs().put(ownerId, cfg);
            }
        });
        return store.read(db -> sanitizeConfigForClient(resolveUserConfig(db, ownerId)));
    }

    // --- SUBJECTS ---
    @PostMapping("/subjects")
    public Subject createSubject(@RequestBody Subject subject, HttpServletRequest request) {
        subject.setOwnerId(authService.resolveRequestOwnerId(request));
        if (subject.getId() == null || subject.getId().isBlank()) {
            subject.setId(UUID.randomUUID().toString().substring(0, 8));
        }
        if (subject.getCode() == null || subject.getCode().isBlank()) {
            subject.setCode(subject.getId());
        }
        if (subject.getShortTitle() == null || subject.getShortTitle().isBlank()) {
            subject.setShortTitle(subject.getTitle());
        }
        store.write(db -> db.getSubjects().add(subject));
        return subject;
    }

    @PutMapping("/subjects/{id}")
    public ResponseEntity<Subject> updateSubject(@PathVariable String id, @RequestBody Subject updated) {
        boolean[] found = {false};
        store.write(db -> {
            for (Subject s : db.getSubjects()) {
                if (s.getId().equals(id)) {
                    s.setTitle(updated.getTitle());
                    s.setShortTitle(updated.getShortTitle());
                    s.setCode(updated.getCode());
                    s.setDescription(updated.getDescription());
                    s.setColor(updated.getColor());
                    s.setIcon(updated.getIcon());
                    s.setTeacher(updated.getTeacher());
                    s.setTeacherAvatar(updated.getTeacherAvatar());
                    s.setCategory(updated.getCategory());
                    s.setGroupId(updated.getGroupId());
                    s.setSetupCompleted(updated.isSetupCompleted());
                    if (updated.getIocCourseId() != null) s.setIocCourseId(updated.getIocCourseId());
                    found[0] = true;
                    break;
                }
            }
        });
        return found[0] ? ResponseEntity.ok(updated) : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/subjects/{id}")
    public ResponseEntity<Void> deleteSubject(@PathVariable String id) {
        store.write(db -> {
            db.getSubjects().removeIf(s -> s.getId().equals(id));
            db.getLessons().removeIf(l -> l.getSubjectId().equals(id));
            db.getTasks().removeIf(t -> t.getSubjectId().equals(id));
        });
        return ResponseEntity.noContent().build();
    }

    // --- SUBJECT GROUPS ---
    @PostMapping("/groups")
    public SubjectGroup createGroup(@RequestBody SubjectGroup group, HttpServletRequest request) {
        group.setOwnerId(authService.resolveRequestOwnerId(request));
        if (group.getId() == null || group.getId().isBlank()) {
            group.setId(UUID.randomUUID().toString().substring(0, 8));
        }
        store.write(db -> db.getGroups().add(group));
        return group;
    }

    @PutMapping("/groups/{id}")
    public ResponseEntity<SubjectGroup> updateGroup(@PathVariable String id, @RequestBody SubjectGroup updated) {
        boolean[] found = {false};
        store.write(db -> {
            for (SubjectGroup g : db.getGroups()) {
                if (g.getId().equals(id)) {
                    g.setTitle(updated.getTitle());
                    g.setSubtitle(updated.getSubtitle());
                    g.setDescription(updated.getDescription());
                    g.setColor(updated.getColor());
                    g.setIcon(updated.getIcon());
                    found[0] = true;
                    break;
                }
            }
        });
        return found[0] ? ResponseEntity.ok(updated) : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/groups/{id}")
    public ResponseEntity<Void> deleteGroup(@PathVariable String id) {
        store.write(db -> {
            db.getGroups().removeIf(g -> g.getId().equals(id));
            for (Subject s : db.getSubjects()) {
                if (id.equals(s.getGroupId())) {
                    s.setGroupId("");
                }
            }
        });
        return ResponseEntity.noContent().build();
    }

    // --- LESSONS ---
    @PostMapping("/lessons")
    public Lesson createLesson(@RequestBody Lesson lesson, HttpServletRequest request) {
        lesson.setOwnerId(authService.resolveRequestOwnerId(request));
        if (lesson.getId() == null || lesson.getId().isBlank()) {
            lesson.setId(UUID.randomUUID().toString().substring(0, 8));
        }
        if (lesson.getQuiz() == null || lesson.getQuiz().isEmpty()) {
            lesson.setQuiz(noteImporterService.extractQuiz(lesson.getContent()));
        }
        store.write(db -> db.getLessons().add(lesson));
        return lesson;
    }

    @PutMapping("/lessons/{id}")
    public ResponseEntity<Lesson> updateLesson(@PathVariable String id, @RequestBody Lesson updated) {
        boolean[] found = {false};
        store.write(db -> {
            for (Lesson l : db.getLessons()) {
                if (l.getId().equals(id)) {
                    l.setUnit(updated.getUnit());
                    l.setTitle(updated.getTitle());
                    l.setSummary(updated.getSummary());
                    l.setContent(updated.getContent());
                    l.setAudioUrl(updated.getAudioUrl());
                    l.setCompleted(updated.isCompleted());
                    l.setOrderIndex(updated.getOrderIndex());
                    l.setQuiz(noteImporterService.extractQuiz(updated.getContent()));
                    found[0] = true;
                    break;
                }
            }
        });
        return found[0] ? ResponseEntity.ok(updated) : ResponseEntity.notFound().build();
    }

    @PatchMapping("/lessons/{id}/toggle")
    public ResponseEntity<Lesson> toggleLesson(@PathVariable String id) {
        Lesson[] target = {null};
        store.write(db -> {
            for (Lesson l : db.getLessons()) {
                if (l.getId().equals(id)) {
                    l.setCompleted(!l.isCompleted());
                    target[0] = l;
                    break;
                }
            }
        });
        return target[0] != null ? ResponseEntity.ok(target[0]) : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/lessons/{id}")
    public ResponseEntity<Void> deleteLesson(@PathVariable String id) {
        store.write(db -> db.getLessons().removeIf(l -> l.getId().equals(id)));
        return ResponseEntity.noContent().build();
    }

    // --- TASKS ---
    @PostMapping("/tasks")
    public TaskItem createTask(@RequestBody TaskItem task, HttpServletRequest request) {
        task.setOwnerId(authService.resolveRequestOwnerId(request));
        if (task.getId() == null || task.getId().isBlank()) {
            task.setId(UUID.randomUUID().toString().substring(0, 8));
        }
        store.write(db -> db.getTasks().add(task));
        return task;
    }

    @PatchMapping("/tasks/{id}/toggle")
    public ResponseEntity<TaskItem> toggleTask(@PathVariable String id) {
        TaskItem[] target = {null};
        store.write(db -> {
            for (TaskItem t : db.getTasks()) {
                if (t.getId().equals(id)) {
                    t.setStatus("done".equalsIgnoreCase(t.getStatus()) ? "pending" : "done");
                    target[0] = t;
                    break;
                }
            }
        });
        return target[0] != null ? ResponseEntity.ok(target[0]) : ResponseEntity.notFound().build();
    }

    @PutMapping("/tasks/{id}")
    public ResponseEntity<TaskItem> updateTask(@PathVariable String id, @RequestBody TaskItem updated) {
        boolean[] found = {false};
        String[] gradeAlert = {null};
        store.write(db -> {
            for (TaskItem t : db.getTasks()) {
                if (t.getId().equals(id)) {
                    String prevGrade = t.getGrade() != null ? t.getGrade().trim() : "";
                    String nextGrade = updated.getGrade() != null ? updated.getGrade().trim() : "";
                    t.setTitle(updated.getTitle());
                    t.setDescription(updated.getDescription());
                    t.setDueDate(updated.getDueDate());
                    t.setStatus(updated.getStatus());
                    t.setGrade(updated.getGrade());
                    t.setWeight(updated.getWeight());
                    found[0] = true;
                    if (!nextGrade.isBlank() && !nextGrade.equals(prevGrade) && db.getConfig().isBotNotifyGrades()) {
                        String subName = db.getSubjects().stream()
                                .filter(s -> s.getId().equals(t.getSubjectId()))
                                .map(Subject::getTitle)
                                .findFirst().orElse("Asignatura");
                        gradeAlert[0] = "🏆 ¡Nueva nota registrada!\n" + subName + " · " + t.getTitle() + ": " + nextGrade;
                    }
                    break;
                }
            }
        });
        if (gradeAlert[0] != null) {
            telegramBotService.sendToConfiguredChat(gradeAlert[0]);
        }
        return found[0] ? ResponseEntity.ok(updated) : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/tasks/{id}")
    public ResponseEntity<Void> deleteTask(@PathVariable String id) {
        store.write(db -> db.getTasks().removeIf(t -> t.getId().equals(id)));
        return ResponseEntity.noContent().build();
    }

    // --- UPLOADS ---
    @PostMapping("/uploads/{subjectId}")
    public UploadedFile uploadFile(
            @PathVariable String subjectId,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "folder", defaultValue = "otros") String folder) throws IOException {
        return backupService.saveUploadedFile(subjectId, file, folder);
    }

    @GetMapping("/uploads/{subjectId}/{storedName}")
    public ResponseEntity<Resource> downloadUpload(
            @PathVariable String subjectId,
            @PathVariable String storedName,
            @RequestParam(value = "inline", defaultValue = "false") boolean inline) throws IOException {
        Resource resource = backupService.loadUploadedFile(subjectId, storedName);
        String disposition = inline ? "inline" : "attachment";
        MediaType mediaType = MediaType.APPLICATION_OCTET_STREAM;
        if (inline) {
            String lower = storedName.toLowerCase();
            if (lower.endsWith(".pdf")) mediaType = MediaType.APPLICATION_PDF;
            else if (lower.endsWith(".png")) mediaType = MediaType.IMAGE_PNG;
            else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) mediaType = MediaType.IMAGE_JPEG;
            else if (lower.endsWith(".gif")) mediaType = MediaType.IMAGE_GIF;
            else if (lower.endsWith(".webp")) mediaType = MediaType.parseMediaType("image/webp");
            else if (lower.endsWith(".svg")) mediaType = MediaType.parseMediaType("image/svg+xml");
            else if (lower.endsWith(".txt") || lower.endsWith(".md")) mediaType = MediaType.TEXT_PLAIN;
            else if (lower.endsWith(".html") || lower.endsWith(".htm")) mediaType = MediaType.TEXT_HTML;
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition + "; filename=\"" + storedName + "\"")
                .contentType(mediaType)
                .body(resource);
    }

    @DeleteMapping("/uploads/{id}")
    public ResponseEntity<Void> deleteUpload(@PathVariable String id) {
        store.write(db -> db.getUploads().removeIf(u -> u.getId().equals(id)));
        try {
            Files.deleteIfExists(store.getUploadsDir().resolve("_web-solutions").resolve("web-sol-" + id + ".md"));
        } catch (IOException ignored) {
        }
        return ResponseEntity.noContent().build();
    }

    private String loadOrGenerateWebSolution(String ownerId, String subjectId, UploadedFile upload, boolean refresh)
            throws IOException, InterruptedException {
        Path cacheDir = store.getUploadsDir().resolve("_web-solutions");
        Files.createDirectories(cacheDir);
        Path cacheFile = cacheDir.resolve("web-sol-" + upload.getId() + ".md");
        if (!refresh && Files.exists(cacheFile)) {
            String cached = Files.readString(cacheFile);
            if (!cached.isBlank()) return cached;
        }
        Resource resource = backupService.loadUploadedFile(subjectId, upload.getStoredName());
        byte[] bytes = resource.getInputStream().readAllBytes();
        String markdown = aiAssistantService.generateWebSolutionFromPdf(ownerId, upload.getOriginalName(), bytes);
        if (markdown != null && !markdown.isBlank()) {
            Files.writeString(cacheFile, markdown);
        }
        return markdown;
    }

    private UploadedFile findOwnedUpload(String ownerId, String subjectId, String uploadId) {
        return store.read(db -> db.getUploads().stream()
                .filter(u -> u.getId().equals(uploadId) && subjectId.equals(u.getSubjectId()))
                .filter(u -> authService.matchesOwner(u.getOwnerId(), ownerId))
                .findFirst()
                .orElse(null));
    }

    @PostMapping("/uploads/{subjectId}/{uploadId}/web-solution")
    public ResponseEntity<?> getOrGenerateWebSolution(
            @PathVariable String subjectId,
            @PathVariable String uploadId,
            @RequestParam(value = "refresh", defaultValue = "false") boolean refresh,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        UploadedFile upload = findOwnedUpload(ownerId, subjectId, uploadId);
        if (upload == null) {
            return ResponseEntity.status(404).body(Map.of("error", "Archivo no encontrado."));
        }
        try {
            String markdown = loadOrGenerateWebSolution(ownerId, subjectId, upload, refresh);
            return ResponseEntity.ok(Map.of(
                    "uploadId", upload.getId(),
                    "title", upload.getOriginalName(),
                    "markdown", markdown != null ? markdown : ""
            ));
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo generar la solución web."));
        }
    }

    @PostMapping("/uploads/{subjectId}/{uploadId}/to-quiz")
    public ResponseEntity<?> convertUploadToQuiz(
            @PathVariable String subjectId,
            @PathVariable String uploadId,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        UploadedFile upload = findOwnedUpload(ownerId, subjectId, uploadId);
        if (upload == null) {
            return ResponseEntity.status(404).body(Map.of("error", "Archivo no encontrado."));
        }
        try {
            String markdown = loadOrGenerateWebSolution(ownerId, subjectId, upload, false);
            String title = body != null && body.get("title") != null
                    ? String.valueOf(body.get("title"))
                    : ("Quiz · " + upload.getOriginalName());
            int count = 6;
            if (body != null && body.get("count") instanceof Number n) {
                count = n.intValue();
            }
            return ResponseEntity.ok(quizService.generateAndSaveQuizFromText(subjectId, title, markdown, count, ownerId));
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo crear el cuestionario."));
        }
    }

    @PostMapping("/uploads/{subjectId}/{uploadId}/ask")
    public ResponseEntity<?> askAboutUpload(
            @PathVariable String subjectId,
            @PathVariable String uploadId,
            @RequestBody Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        UploadedFile upload = findOwnedUpload(ownerId, subjectId, uploadId);
        if (upload == null) {
            return ResponseEntity.status(404).body(Map.of("error", "Archivo no encontrado."));
        }
        String question = body != null && body.get("question") != null ? String.valueOf(body.get("question")).trim() : "";
        if (question.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Escribe una pregunta."));
        }
        try {
            String markdown = loadOrGenerateWebSolution(ownerId, subjectId, upload, false);
            String snippet = markdown.length() > 18_000 ? markdown.substring(0, 18_000) : markdown;
            StringBuilder historyBlock = new StringBuilder();
            if (body != null && body.get("history") instanceof List<?> rawHistory && !rawHistory.isEmpty()) {
                int start = Math.max(0, rawHistory.size() - 10);
                for (int i = start; i < rawHistory.size(); i++) {
                    if (rawHistory.get(i) instanceof Map<?, ?> msg) {
                        String role = "assistant".equals(String.valueOf(msg.get("role"))) ? "Asistente" : "Estudiante";
                        String content = msg.get("content") != null ? String.valueOf(msg.get("content")).trim() : "";
                        if (!content.isEmpty()) {
                            String trimmed = content.length() > 1500 ? content.substring(0, 1500) + "..." : content;
                            historyBlock.append(role).append(": ").append(trimmed).append("\n\n");
                        }
                    }
                }
            }
            String prompt = """
                    Trabajas en un chat de estudio sobre esta solución/documento (%s) convertida a web:
                    %s

                    %sPETICIÓN ACTUAL DEL ESTUDIANTE:
                    %s

                    Responde en español, en Markdown claro y directo, manteniendo el hilo de la conversación.
                    """.formatted(
                    upload.getOriginalName(),
                    snippet,
                    historyBlock.length() > 0 ? "HISTORIAL RECIENTE DEL CHAT:\n" + historyBlock : "",
                    question
            );
            String answer = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
            GeneratedActivity activity = saveGeneratedActivity(ownerId, subjectId, upload, question, answer);
            return ResponseEntity.ok(Map.of("answer", answer, "activityId", activity.getId()));
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "Error al consultar la IA."));
        }
    }

    private GeneratedActivity saveGeneratedActivity(String ownerId, String subjectId, UploadedFile upload, String question, String answer) {
        String lower = question.toLowerCase(Locale.ROOT);
        String type = "ia";
        if (lower.contains("resum")) type = "resumen";
        else if (lower.contains("flashcard") || lower.contains("tarjeta")) type = "flashcards";
        else if (lower.contains("cuestionario") || lower.contains("quiz") || lower.contains("pregunta") || lower.contains("test")) type = "cuestionario";
        else if (lower.contains("esquema") || lower.contains("apunte")) type = "apuntes";

        String shortPrompt = question.length() > 70 ? question.substring(0, 67) + "..." : question;
        GeneratedActivity activity = new GeneratedActivity();
        activity.setId(UUID.randomUUID().toString().substring(0, 8));
        activity.setSubjectId(subjectId);
        activity.setOwnerId(ownerId);
        activity.setUploadId(upload.getId());
        activity.setType(type);
        activity.setTitle(shortPrompt + " (" + upload.getOriginalName() + ")");
        activity.setPrompt(question);
        activity.setContent(answer);
        activity.setCreatedAt(java.time.LocalDateTime.now().withNano(0).toString());
        store.write(db -> db.getGeneratedActivities().add(0, activity));
        return activity;
    }

    @PostMapping("/uploads/{subjectId}/{uploadId}/studio")
    public ResponseEntity<?> generateStudioArtifact(
            @PathVariable String subjectId,
            @PathVariable String uploadId,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        UploadedFile upload = findOwnedUpload(ownerId, subjectId, uploadId);
        if (upload == null) {
            return ResponseEntity.status(404).body(Map.of("error", "Archivo no encontrado."));
        }
        String type = body != null && body.get("type") != null
                ? String.valueOf(body.get("type")).trim().toLowerCase(Locale.ROOT)
                : "flashcards";
        try {
            String markdown = loadOrGenerateWebSolution(ownerId, subjectId, upload, false);
            String snippet = markdown.length() > 18_000 ? markdown.substring(0, 18_000) : markdown;

            if ("flashcards".equals(type)) {
                String prompt = """
                        Eres un tutor experto estilo NotebookLM. A partir de esta solución/documento (%s), genera entre 10 y 15 tarjetas de estudio (flashcards) en español cubriendo los conceptos y preguntas clave.
                        Devuelve ÚNICAMENTE un array JSON válido (sin texto ni bloques markdown alrededor) con este formato exacto:
                        [
                          {
                            "front": "Pregunta o concepto claro en el anverso",
                            "back": "Respuesta precisa y fácil de recordar en el reverso"
                          }
                        ]

                        CONTENIDO:
                        %s
                        """.formatted(upload.getOriginalName(), snippet);
                String raw = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
                List<Map<String, Object>> cards = parseFlashcardsFlexible(raw);
                String jsonPart = objectMapper.writeValueAsString(cards);
                GeneratedActivity activity = new GeneratedActivity();
                activity.setId(UUID.randomUUID().toString().substring(0, 8));
                activity.setSubjectId(subjectId);
                activity.setOwnerId(ownerId);
                activity.setUploadId(upload.getId());
                activity.setType("flashcards");
                activity.setTitle("Flashcards · " + upload.getOriginalName());
                activity.setPrompt("Generar flashcards interactivas");
                activity.setContent(jsonPart);
                activity.setCreatedAt(java.time.LocalDateTime.now().withNano(0).toString());
                store.write(db -> db.getGeneratedActivities().add(0, activity));
                return ResponseEntity.ok(Map.of("activity", activity, "cards", cards));
            } else {
                String prompt = buildStudyGuidePrompt(upload.getOriginalName(), snippet);
                String content = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
                GeneratedActivity activity = new GeneratedActivity();
                activity.setId(UUID.randomUUID().toString().substring(0, 8));
                activity.setSubjectId(subjectId);
                activity.setOwnerId(ownerId);
                activity.setUploadId(upload.getId());
                activity.setType("resumen");
                activity.setTitle("Guía de estudio · " + upload.getOriginalName());
                activity.setPrompt("Generar guía de estudio estilo NotebookLM");
                activity.setContent(content);
                activity.setCreatedAt(java.time.LocalDateTime.now().withNano(0).toString());
                store.write(db -> db.getGeneratedActivities().add(0, activity));
                return ResponseEntity.ok(Map.of("activity", activity));
            }
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo generar el recurso de estudio."));
        }
    }

    private List<Map<String, Object>> parseFlashcardsFlexible(String raw) throws IOException {
        if (raw == null || raw.isBlank()) {
            throw new IOException("La IA devolvió una respuesta vacía.");
        }
        int start = raw.indexOf('[');
        int end = raw.lastIndexOf(']');
        if (start >= 0 && end > start) {
            try {
                List<Map<String, Object>> parsed = objectMapper.readValue(raw.substring(start, end + 1), new TypeReference<>() {});
                if (!parsed.isEmpty()) return parsed;
            } catch (Exception ignored) {
            }
        }
        List<Map<String, Object>> fallback = new java.util.ArrayList<>();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
                "(?:\\*\\*)?Pregunta(?:\\*\\*)?:\\s*(.+?)\\R+\\s*[-*]?\\s*(?:\\*\\*)?Respuesta(?:\\*\\*)?:\\s*(.+?)(?=\\R\\s*(?:---|###|\\*\\*Tarjeta|\\*\\*Pregunta|$))",
                java.util.regex.Pattern.CASE_INSENSITIVE | java.util.regex.Pattern.DOTALL
        ).matcher(raw);
        while (m.find()) {
            String f = m.group(1).trim();
            String b = m.group(2).trim();
            if (!f.isEmpty() && !b.isEmpty()) {
                fallback.add(Map.of("front", f, "back", b));
            }
        }
        if (fallback.isEmpty()) {
            throw new IOException("No se pudieron extraer tarjetas de estudio válidas.");
        }
        return fallback;
    }

    private String buildStudyGuidePrompt(String sourceLabel, String content) {
        return """
                Crea una FICHA DE ESTUDIO DE EXAMEN en español sobre "%s".
                REGLAS ESTRICTAS DE FORMATO:
                - NO saludes, NO digas "¡Hola!", NO te presentes ni pongas introducciones. Empieza directamente con el título.
                - Usa EXACTAMENTE esta estructura en Markdown limpio:

                # 📚 Ficha de Estudio: [Tema principal]

                > 💡 **Idea clave del tema:** [1 o 2 frases directas resumiendo la esencia del tema]

                ## 📊 Tabla de conceptos clave
                | Concepto | Qué es (definición corta) | Clave / Ejemplo de examen |
                | :--- | :--- | :--- |
                | ... | ... | ... |
                (Incluye entre 5 y 8 filas con los conceptos más importantes)

                ## ⚠️ Trampas típicas de examen
                - ❌ **Confusión frecuente:** ... → ✅ **Correcto:** ...
                (3 a 4 trampas concretas)

                ## 🧠 Autoevaluación rápida
                1. **Pregunta 1:** ...
                > **Respuesta:** ...
                2. **Pregunta 2:** ...
                > **Respuesta:** ...
                3. **Pregunta 3:** ...
                > **Respuesta:** ...

                CONTENIDO DE REFERENCIA:
                %s
                """.formatted(sourceLabel, content);
    }

    @DeleteMapping("/generated-activities/{id}")
    public ResponseEntity<?> deleteGeneratedActivity(@PathVariable String id, HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        boolean[] removed = {false};
        store.write(db -> removed[0] = db.getGeneratedActivities().removeIf(
                a -> id.equals(a.getId()) && authService.matchesOwner(a.getOwnerId(), ownerId)
        ));
        if (!removed[0]) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(Map.of("deleted", id));
    }

    private String buildNotebookContext(String ownerId, String subjectId, List<String> uploadIds, List<String> lessonIds)
            throws IOException, InterruptedException {
        List<UploadedFile> allUploads = store.read(db -> db.getUploads().stream()
                .filter(u -> subjectId.equals(u.getSubjectId()) && authService.matchesOwner(u.getOwnerId(), ownerId))
                .toList());
        List<Lesson> allLessons = store.read(db -> db.getLessons().stream()
                .filter(l -> subjectId.equals(l.getSubjectId()) && authService.matchesOwner(l.getOwnerId(), ownerId))
                .toList());

        List<UploadedFile> selectedUploads = (uploadIds != null && !uploadIds.isEmpty())
                ? allUploads.stream().filter(u -> uploadIds.contains(u.getId())).toList()
                : ((lessonIds == null || lessonIds.isEmpty()) ? allUploads.stream().limit(4).toList() : List.of());
        List<Lesson> selectedLessons = (lessonIds != null && !lessonIds.isEmpty())
                ? allLessons.stream().filter(l -> lessonIds.contains(l.getId())).toList()
                : List.of();

        StringBuilder ctx = new StringBuilder();
        for (UploadedFile u : selectedUploads) {
            if (ctx.length() >= 28_000) break;
            String text = loadOrGenerateWebSolution(ownerId, subjectId, u, false);
            if (text != null && !text.isBlank()) {
                ctx.append("=== FUENTE PDF: ").append(u.getOriginalName()).append(" ===\n")
                   .append(text.length() > 10_000 ? text.substring(0, 10_000) : text)
                   .append("\n\n");
            }
        }
        for (Lesson l : selectedLessons) {
            if (ctx.length() >= 28_000) break;
            String content = l.getContent() != null ? l.getContent() : "";
            if (!content.isBlank()) {
                ctx.append("=== TEMARIO: ").append(l.getTitle()).append(" ===\n")
                   .append(content.length() > 8_000 ? content.substring(0, 8_000) : content)
                   .append("\n\n");
            }
        }
        String result = ctx.toString().trim();
        if (result.isEmpty()) {
            throw new IllegalArgumentException("Selecciona al menos una fuente (PDF o tema) con contenido.");
        }
        return result.length() > 28_000 ? result.substring(0, 28_000) : result;
    }

    @SuppressWarnings("unchecked")
    private List<String> toStringList(Object val) {
        if (val instanceof List<?> list) {
            return list.stream().map(String::valueOf).toList();
        }
        return List.of();
    }

    @PostMapping("/subjects/{subjectId}/notebook/ask")
    public ResponseEntity<?> askSubjectNotebook(
            @PathVariable String subjectId,
            @RequestBody Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        String question = body != null && body.get("question") != null ? String.valueOf(body.get("question")).trim() : "";
        if (question.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Escribe una pregunta."));
        }
        try {
            String context = buildNotebookContext(
                    ownerId,
                    subjectId,
                    toStringList(body.get("uploadIds")),
                    toStringList(body.get("lessonIds"))
            );
            StringBuilder historyBlock = new StringBuilder();
            if (body.get("history") instanceof List<?> rawHistory && !rawHistory.isEmpty()) {
                int start = Math.max(0, rawHistory.size() - 10);
                for (int i = start; i < rawHistory.size(); i++) {
                    if (rawHistory.get(i) instanceof Map<?, ?> msg) {
                        String role = "assistant".equals(String.valueOf(msg.get("role"))) ? "Asistente" : "Estudiante";
                        String content = msg.get("content") != null ? String.valueOf(msg.get("content")).trim() : "";
                        if (!content.isEmpty()) {
                            String trimmed = content.length() > 1500 ? content.substring(0, 1500) + "..." : content;
                            historyBlock.append(role).append(": ").append(trimmed).append("\n\n");
                        }
                    }
                }
            }
            String prompt = """
                    Eres un asistente estilo NotebookLM. Responde basándote ÚNICAMENTE en las fuentes seleccionadas de la biblioteca de la asignatura:
                    %s

                    %sPETICIÓN ACTUAL DEL ESTUDIANTE:
                    %s

                    Responde en español, en Markdown claro y bien estructurado, citando la fuente cuando sea útil.
                    """.formatted(
                    context,
                    historyBlock.length() > 0 ? "HISTORIAL RECIENTE DEL CHAT:\n" + historyBlock : "",
                    question
            );
            String answer = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
            UploadedFile dummy = new UploadedFile();
            dummy.setId("notebook");
            dummy.setOriginalName("Biblioteca");
            GeneratedActivity activity = saveGeneratedActivity(ownerId, subjectId, dummy, question, answer);
            return ResponseEntity.ok(Map.of("answer", answer, "activityId", activity.getId()));
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "Error al consultar la biblioteca."));
        }
    }

    @PostMapping("/subjects/{subjectId}/notebook/studio")
    public ResponseEntity<?> generateSubjectNotebookStudio(
            @PathVariable String subjectId,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        String type = body != null && body.get("type") != null
                ? String.valueOf(body.get("type")).trim().toLowerCase(Locale.ROOT)
                : "flashcards";
        try {
            String context = buildNotebookContext(
                    ownerId,
                    subjectId,
                    toStringList(body != null ? body.get("uploadIds") : null),
                    toStringList(body != null ? body.get("lessonIds") : null)
            );
            if ("flashcards".equals(type)) {
                String prompt = """
                        Eres un tutor experto estilo NotebookLM. A partir de las siguientes fuentes de la biblioteca, genera entre 10 y 15 tarjetas de estudio (flashcards) en español cubriendo los conceptos clave.
                        Devuelve ÚNICAMENTE un array JSON válido (sin texto ni bloques markdown alrededor) con este formato exacto:
                        [
                          {
                            "front": "Pregunta o concepto claro en el anverso",
                            "back": "Respuesta precisa y fácil de recordar en el reverso"
                          }
                        ]

                        FUENTES:
                        %s
                        """.formatted(context);
                String raw = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
                List<Map<String, Object>> cards = parseFlashcardsFlexible(raw);
                String jsonPart = objectMapper.writeValueAsString(cards);
                GeneratedActivity activity = new GeneratedActivity();
                activity.setId(UUID.randomUUID().toString().substring(0, 8));
                activity.setSubjectId(subjectId);
                activity.setOwnerId(ownerId);
                activity.setUploadId("notebook");
                activity.setType("flashcards");
                activity.setTitle("Flashcards · Biblioteca (" + cards.size() + ")");
                activity.setPrompt("Generar flashcards desde Biblioteca");
                activity.setContent(jsonPart);
                activity.setCreatedAt(java.time.LocalDateTime.now().withNano(0).toString());
                store.write(db -> db.getGeneratedActivities().add(0, activity));
                return ResponseEntity.ok(Map.of("activity", activity, "cards", cards));
            } else {
                String prompt = buildStudyGuidePrompt("Biblioteca de la asignatura", context);
                String content = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
                GeneratedActivity activity = new GeneratedActivity();
                activity.setId(UUID.randomUUID().toString().substring(0, 8));
                activity.setSubjectId(subjectId);
                activity.setOwnerId(ownerId);
                activity.setUploadId("notebook");
                activity.setType("resumen");
                activity.setTitle("Guía de estudio · Biblioteca");
                activity.setPrompt("Generar guía de estudio desde Biblioteca");
                activity.setContent(content);
                activity.setCreatedAt(java.time.LocalDateTime.now().withNano(0).toString());
                store.write(db -> db.getGeneratedActivities().add(0, activity));
                return ResponseEntity.ok(Map.of("activity", activity));
            }
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo generar el recurso."));
        }
    }

    @PostMapping("/subjects/{subjectId}/notebook/to-quiz")
    public ResponseEntity<?> generateSubjectNotebookQuiz(
            @PathVariable String subjectId,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        try {
            String context = buildNotebookContext(
                    ownerId,
                    subjectId,
                    toStringList(body != null ? body.get("uploadIds") : null),
                    toStringList(body != null ? body.get("lessonIds") : null)
            );
            String title = body != null && body.get("title") != null
                    ? String.valueOf(body.get("title"))
                    : "Quiz · Biblioteca";
            String mode = body != null && body.get("mode") != null
                    ? String.valueOf(body.get("mode"))
                    : "repaso";
            int count = 8;
            if (body != null && body.get("count") instanceof Number n) {
                count = n.intValue();
            }
            return ResponseEntity.ok(quizService.generateAndSaveQuizFromText(subjectId, title, context, count, mode, ownerId));
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo crear el cuestionario."));
        }
    }

    @PostMapping("/subjects/{subjectId}/notebook/quizzes/{quizId}/enrich")
    public ResponseEntity<?> enrichSubjectNotebookQuiz(
            @PathVariable String subjectId,
            @PathVariable String quizId,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        try {
            String context = buildNotebookContext(
                    ownerId,
                    subjectId,
                    toStringList(body != null ? body.get("uploadIds") : null),
                    toStringList(body != null ? body.get("lessonIds") : null)
            );
            String action = body != null && body.get("action") != null
                    ? String.valueOf(body.get("action"))
                    : "add";
            int count = 5;
            if (body != null && body.get("count") instanceof Number n) {
                count = n.intValue();
            }
            return ResponseEntity.ok(quizService.enrichQuizWithContext(quizId, subjectId, context, count, action, ownerId));
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo enriquecer el cuestionario."));
        }
    }

    @PostMapping("/subjects/{subjectId}/notebook/review-missed")
    public ResponseEntity<?> reviewMissedQuestions(
            @PathVariable String subjectId,
            @RequestBody Map<String, Object> body,
            HttpServletRequest request) {
        String ownerId = authService.resolveRequestOwnerId(request);
        String type = body != null && body.get("type") != null
                ? String.valueOf(body.get("type")).trim().toLowerCase(Locale.ROOT)
                : "quiz";
        String missedText = body != null && body.get("missedText") != null
                ? String.valueOf(body.get("missedText")).trim()
                : "";
        if (missedText.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "No hay preguntas falladas para repasar."));
        }
        try {
            if ("flashcards".equals(type)) {
                String prompt = """
                        El estudiante ha fallado estas preguntas. Crea entre 5 y 10 tarjetas de estudio (flashcards) en español para reforzar exactamente estos conceptos y evitar volver a fallarlos.
                        Devuelve ÚNICAMENTE un array JSON válido:
                        [
                          {
                            "front": "Concepto o pregunta clave a reforzar",
                            "back": "Explicación clara y regla para recordarlo"
                          }
                        ]

                        PREGUNTAS FALLADAS:
                        %s
                        """.formatted(missedText);
                String raw = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
                int start = raw.indexOf('[');
                int end = raw.lastIndexOf(']');
                if (start < 0 || end <= start) {
                    throw new IOException("No se pudieron generar flashcards de repaso.");
                }
                String jsonPart = raw.substring(start, end + 1);
                List<Map<String, Object>> cards = objectMapper.readValue(jsonPart, new TypeReference<>() {});
                GeneratedActivity activity = new GeneratedActivity();
                activity.setId(UUID.randomUUID().toString().substring(0, 8));
                activity.setSubjectId(subjectId);
                activity.setOwnerId(ownerId);
                activity.setUploadId("notebook");
                activity.setType("flashcards");
                activity.setTitle("Repaso de fallos · Flashcards");
                activity.setPrompt("Repaso de preguntas falladas");
                activity.setContent(jsonPart);
                activity.setCreatedAt(java.time.LocalDateTime.now().withNano(0).toString());
                store.write(db -> db.getGeneratedActivities().add(0, activity));
                return ResponseEntity.ok(Map.of("activity", activity, "cards", cards));
            } else {
                String title = body != null && body.get("title") != null
                        ? String.valueOf(body.get("title"))
                        : "Quiz · Repaso de fallos";
                return ResponseEntity.ok(quizService.generateAndSaveQuizFromText(subjectId, title, missedText, 6, "fallos", ownerId));
            }
        } catch (Exception e) {
            return ResponseEntity.status(400).body(Map.of("error", e.getMessage() != null ? e.getMessage() : "No se pudo generar el repaso de fallos."));
        }
    }

    @GetMapping("/quizzes/{id}/pdf")
    public ResponseEntity<byte[]> exportQuizPdf(
            @PathVariable String id,
            @RequestParam(value = "solutions", defaultValue = "true") boolean solutions,
            HttpServletRequest request) throws IOException {
        String ownerId = authService.resolveRequestOwnerId(request);
        GeneratedQuiz quiz = store.read(db -> db.getQuizzes().stream()
                .filter(q -> id.equals(q.getId()) && authService.matchesOwner(q.getOwnerId(), ownerId))
                .findFirst()
                .orElse(null));
        if (quiz == null) {
            return ResponseEntity.notFound().build();
        }
        byte[] pdf = pdfExportService.exportQuizPdf(quiz, solutions);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"quiz-" + id + ".pdf\"")
                .body(pdf);
    }

    @GetMapping("/generated-activities/{id}/pdf")
    public ResponseEntity<byte[]> exportGeneratedActivityPdf(
            @PathVariable String id,
            HttpServletRequest request) throws IOException {
        String ownerId = authService.resolveRequestOwnerId(request);
        GeneratedActivity activity = store.read(db -> db.getGeneratedActivities().stream()
                .filter(a -> id.equals(a.getId()) && authService.matchesOwner(a.getOwnerId(), ownerId))
                .findFirst()
                .orElse(null));
        if (activity == null) {
            return ResponseEntity.notFound().build();
        }
        byte[] pdf = pdfExportService.exportActivityPdf(activity);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"estudio-" + id + ".pdf\"")
                .body(pdf);
    }

    // --- HEALTH CHECK (Cloud / Keep-alive) ---
    @GetMapping("/health")
    public Map<String, Object> health() {
        CampusConfig cfg = store.read(db -> db.getConfig());
        return Map.of(
                "status", "ok",
                "telegramEnabled", cfg != null && cfg.isTelegramEnabled(),
                "aiProvider", cfg != null && cfg.getAiProvider() != null ? cfg.getAiProvider() : "none"
        );
    }

    // --- SEARCH ---
    @GetMapping("/search")
    public List<Map<String, Object>> search(@RequestParam(name = "q", defaultValue = "") String query) {
        return searchService.search(query);
    }

    // --- IOC CHROME EXTENSION COURSE DICTIONARY & GRADE SYNC ---
    @CrossOrigin(origins = "*")
    @GetMapping("/ioc/courses")
    public List<Map<String, String>> listIocCourses() {
        return store.read(db -> db.getSubjects().stream()
                .filter(s -> s.getIocCourseId() != null && !s.getIocCourseId().isBlank())
                .map(s -> Map.of(
                        "subjectId", s.getId(),
                        "title", s.getTitle() != null ? s.getTitle() : s.getId(),
                        "iocCourseId", s.getIocCourseId().trim()
                ))
                .toList());
    }

    @PutMapping("/ioc/courses")
    public Map<String, Object> saveIocCourses(@RequestBody Map<String, String> mapping) {
        store.write(db -> {
            for (Subject s : db.getSubjects()) {
                if (mapping.containsKey(s.getId())) {
                    s.setIocCourseId(mapping.get(s.getId()));
                }
            }
        });
        return Map.of("status", "ok");
    }

    @PostMapping("/ioc/apply-dictionary")
    public Map<String, Object> applyIocDictionary() throws IOException {
        Path dictPath = Path.of("ioc-diccionario.json");
        if (!Files.isRegularFile(dictPath)) {
            return Map.of("status", "error", "message", "No se encontró ioc-diccionario.json en la raíz del proyecto.");
        }
        com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        com.fasterxml.jackson.databind.JsonNode root = mapper.readTree(Files.readString(dictPath));
        com.fasterxml.jackson.databind.JsonNode items = root.path("asignaturas");
        int[] applied = {0};

        store.write(db -> {
            for (com.fasterxml.jackson.databind.JsonNode item : items) {
                String code = item.path("code").asText("").trim();
                String title = item.path("title").asText("").trim();
                String iocId = item.path("iocCourseId").asText("").trim();
                if (title.isBlank() || iocId.isBlank()) continue;

                Subject target = db.getSubjects().stream()
                        .filter(s -> iocId.equals(s.getIocCourseId()) || title.equalsIgnoreCase(s.getTitle()))
                        .findFirst()
                        .orElse(null);

                if (target == null) {
                    // Reutilizar placeholder neutral ("Asignatura 1/2/3") si aún no tiene ID IOC
                    target = db.getSubjects().stream()
                            .filter(s -> (s.getIocCourseId() == null || s.getIocCourseId().isBlank())
                                    && s.getTitle() != null && s.getTitle().matches("^Asignatura \\d+$"))
                            .findFirst()
                            .orElse(null);
                }

                if (target != null) {
                    target.setCode(code);
                    target.setTitle(title);
                    target.setShortTitle(code.isBlank() ? title : code);
                    target.setIocCourseId(iocId);
                    target.setSetupCompleted(true);
                } else {
                    Subject created = new Subject();
                    created.setId(UUID.randomUUID().toString().substring(0, 8));
                    created.setCode(code.isBlank() ? created.getId() : code);
                    created.setTitle(title);
                    created.setShortTitle(code.isBlank() ? title : code);
                    created.setIcon("💻");
                    created.setCategory("DAW");
                    created.setIocCourseId(iocId);
                    created.setSetupCompleted(true);
                    db.getSubjects().add(created);
                }
                applied[0]++;
            }
        });

        List<Subject> updatedSubjects = store.read(db -> db.getSubjects());
        return Map.of("status", "ok", "applied", applied[0], "subjects", updatedSubjects);
    }

    @CrossOrigin(origins = "*")
    @PostMapping("/ioc/grades-sync")
    public Map<String, Object> syncIocGrades(@RequestBody Map<String, Object> payload) {
        String courseId = payload.get("courseId") != null ? String.valueOf(payload.get("courseId")).trim() : "";
        @SuppressWarnings("unchecked")
        List<Map<String, String>> incoming = (List<Map<String, String>>) payload.getOrDefault("grades", List.of());
        List<String> updatedAlerts = new java.util.ArrayList<>();
        int[] updatedCount = {0};

        store.write(db -> {
            String targetSubjectId = null;
            if (!courseId.isBlank()) {
                targetSubjectId = db.getSubjects().stream()
                        .filter(s -> courseId.equals(s.getIocCourseId() != null ? s.getIocCourseId().trim() : ""))
                        .map(Subject::getId)
                        .findFirst()
                        .orElse(null);
            }

            for (Map<String, String> g : incoming) {
                String itemTitle = g.getOrDefault("title", "").trim();
                String itemGrade = g.getOrDefault("grade", "").trim();
                if (itemTitle.isBlank() || itemGrade.isBlank() || "-".equals(itemGrade)) continue;

                String needle = itemTitle.toLowerCase();
                for (TaskItem t : db.getTasks()) {
                    if (targetSubjectId != null && !targetSubjectId.equals(t.getSubjectId())) continue;
                    if (t.getTitle() != null && (needle.contains(t.getTitle().toLowerCase()) || t.getTitle().toLowerCase().contains(needle))) {
                        String prev = t.getGrade() != null ? t.getGrade().trim() : "";
                        if (!itemGrade.equals(prev)) {
                            t.setGrade(itemGrade);
                            t.setStatus("done");
                            updatedCount[0]++;
                            if (db.getConfig().isBotNotifyGrades()) {
                                updatedAlerts.add("🏆 " + t.getTitle() + ": " + itemGrade);
                            }
                        }
                    }
                }
            }
        });

        if (!updatedAlerts.isEmpty()) {
            telegramBotService.sendToConfiguredChat("🎓 Notas sincronizadas desde el IOC:\n" + String.join("\n", updatedAlerts));
        }

        return Map.of(
                "status", "ok",
                "received", incoming.size(),
                "updatedCount", updatedCount[0],
                "alerts", updatedAlerts
        );
    }

    private String resolveOwnerIdByIdentity(String email, String username) {
        return store.read(db -> {
            String fromUsers = db.getUsers().stream()
                    .filter(u -> (!email.isBlank() && email.equalsIgnoreCase(u.getEmail()))
                            || (!username.isBlank() && username.equalsIgnoreCase(u.getUsername())))
                    .map(com.micampus.model.UserAccount::getId)
                    .findFirst()
                    .orElse(null);
            if (fromUsers != null && !fromUsers.isBlank()) {
                return fromUsers;
            }
            return db.getUserConfigs().entrySet().stream()
                    .filter(e -> {
                        CampusConfig c = e.getValue();
                        if (c == null) return false;
                        return (!email.isBlank() && (email.equalsIgnoreCase(c.getContactEmail()) || email.equalsIgnoreCase(c.getAuthUsername())))
                                || (!username.isBlank() && username.equalsIgnoreCase(c.getAuthUsername()));
                    })
                    .map(Map.Entry::getKey)
                    .findFirst()
                    .orElse(null);
        });
    }

    @PostMapping("/internal/ioc-bridge")
    public Map<String, Object> syncFromIocBridge(@RequestBody Map<String, Object> payload) {
        String email = payload.get("email") != null ? String.valueOf(payload.get("email")).trim() : "";
        String username = payload.get("username") != null ? String.valueOf(payload.get("username")).trim() : "";

        String ownerId = resolveOwnerIdByIdentity(email, username);

        if (ownerId == null || ownerId.isBlank()) {
            return Map.of("status", "skipped", "reason", "no_matching_user");
        }

        @SuppressWarnings("unchecked")
        List<Map<String, String>> grades = (List<Map<String, String>>) payload.getOrDefault("grades", List.of());
        @SuppressWarnings("unchecked")
        List<Map<String, String>> todos = (List<Map<String, String>>) payload.getOrDefault("todos", List.of());

        int[] updatedGrades = {0};
        int[] createdTodos = {0};
        int[] updatedTodos = {0};

        store.write(db -> {
            List<Subject> userSubjects = db.getSubjects().stream()
                    .filter(s -> authService.matchesOwner(s.getOwnerId(), ownerId))
                    .toList();
            List<TaskItem> userTasks = db.getTasks().stream()
                    .filter(t -> authService.matchesOwner(t.getOwnerId(), ownerId))
                    .toList();

            java.util.function.BiFunction<String, String, String> resolveSubjectId = (cId, cName) -> {
                String cleanId = cId != null ? cId.trim() : "";
                String cleanName = cName != null ? cName.trim().toLowerCase() : "";
                if (!cleanId.isBlank()) {
                    for (Subject s : userSubjects) {
                        if (cleanId.equals(s.getIocCourseId() != null ? s.getIocCourseId().trim() : "")) {
                            return s.getId();
                        }
                    }
                }
                if (!cleanName.isBlank()) {
                    for (Subject s : userSubjects) {
                        String st = s.getTitle() != null ? s.getTitle().trim().toLowerCase() : "";
                        if (!st.isBlank() && (cleanName.contains(st) || st.contains(cleanName))) {
                            return s.getId();
                        }
                    }
                }
                return null;
            };

            for (Map<String, String> g : grades) {
                String title = g.getOrDefault("title", "").trim();
                String grade = g.getOrDefault("grade", "").trim();
                if (title.isBlank() || grade.isBlank() || "-".equals(grade)) continue;
                String subId = resolveSubjectId.apply(g.get("courseId"), g.get("courseName"));
                String needle = title.toLowerCase();
                for (TaskItem t : userTasks) {
                    if (subId != null && !subId.equals(t.getSubjectId())) continue;
                    String tt = t.getTitle() != null ? t.getTitle().toLowerCase() : "";
                    if (!tt.isBlank() && (needle.contains(tt) || tt.contains(needle))) {
                        String prev = t.getGrade() != null ? t.getGrade().trim() : "";
                        if (!grade.equals(prev)) {
                            t.setGrade(grade);
                            t.setStatus("done");
                            updatedGrades[0]++;
                        }
                    }
                }
            }

            for (Map<String, String> td : todos) {
                String title = td.getOrDefault("title", "").trim();
                String dueDate = td.getOrDefault("dueDate", "").trim();
                if (title.isBlank()) continue;
                String subId = resolveSubjectId.apply(td.get("courseId"), td.get("courseName"));
                if (subId == null && !userSubjects.isEmpty()) {
                    subId = userSubjects.get(0).getId();
                }
                if (subId == null) continue;

                String needle = title.toLowerCase();
                TaskItem match = null;
                for (TaskItem t : userTasks) {
                    if (!subId.equals(t.getSubjectId())) continue;
                    String tt = t.getTitle() != null ? t.getTitle().toLowerCase() : "";
                    if (!tt.isBlank() && (tt.equals(needle) || needle.contains(tt) || tt.contains(needle))) {
                        match = t;
                        break;
                    }
                }
                if (match == null) {
                    TaskItem created = new TaskItem();
                    created.setId(java.util.UUID.randomUUID().toString().substring(0, 8));
                    created.setOwnerId(ownerId);
                    created.setSubjectId(subId);
                    created.setTitle(title);
                    created.setDueDate(dueDate);
                    created.setStatus("pending");
                    db.getTasks().add(created);
                    createdTodos[0]++;
                } else if (!dueDate.isBlank() && !dueDate.equals(match.getDueDate())) {
                    match.setDueDate(dueDate);
                    updatedTodos[0]++;
                }
            }
        });

        return Map.of(
                "status", "ok",
                "ownerId", ownerId,
                "updatedGrades", updatedGrades[0],
                "createdTodos", createdTodos[0],
                "updatedTodos", updatedTodos[0]
        );
    }

    @PostMapping("/internal/ai-chat")
    public ResponseEntity<Map<String, String>> internalAiChat(@RequestBody Map<String, Object> payload) {
        String prompt = payload.get("prompt") != null ? String.valueOf(payload.get("prompt")).trim() : "";
        if (prompt.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "prompt is required"));
        }
        String email = payload.get("email") != null ? String.valueOf(payload.get("email")).trim() : "";
        String username = payload.get("username") != null ? String.valueOf(payload.get("username")).trim() : "";
        String ownerId = null;
        if (!email.isBlank() || !username.isBlank()) {
            ownerId = resolveOwnerIdByIdentity(email, username);
            if (ownerId == null || ownerId.isBlank()) {
                return ResponseEntity.status(403).body(Map.of("error", "No matching MiCampus user with AI key configured"));
            }
        }
        try {
            String reply = aiAssistantService.transformWithConfiguredAiForOwner(ownerId, "raw", prompt);
            return ResponseEntity.ok(Map.of("reply", reply != null ? reply.trim() : ""));
        } catch (Exception ex) {
            return ResponseEntity.status(502).body(Map.of("error", ex.getMessage() != null ? ex.getMessage() : "AI error"));
        }
    }

    @CrossOrigin(origins = "*")
    @PostMapping("/ioc/orchestrator-sync")
    public Map<String, Object> syncOrchestratorConfig(
            @RequestBody Map<String, Object> payload,
            HttpServletRequest request
    ) {
        String ownerId = authService.resolveRequestOwnerId(request);
        String moodleToken = payload.get("moodleToken") != null ? String.valueOf(payload.get("moodleToken")).trim() : "";
        String chatId = payload.get("chatId") != null ? String.valueOf(payload.get("chatId")).trim() : "";
        @SuppressWarnings("unchecked")
        List<String> botTokens = payload.get("botTokens") instanceof List<?> rawList
                ? rawList.stream().filter(java.util.Objects::nonNull).map(String::valueOf).map(String::trim)
                        .filter(s -> !s.isBlank()).toList()
                : List.of();

        int[] activeExtras = {0};
        store.write(db -> {
            com.micampus.model.CampusConfig cfg = (ownerId != null && !ownerId.isBlank())
                    ? db.getUserConfigs().computeIfAbsent(ownerId, k -> new com.micampus.model.CampusConfig())
                    : db.getConfig();

            if (!moodleToken.isBlank()) {
                cfg.setIocMoodleToken(moodleToken);
            }
            if (!chatId.isBlank() && (cfg.getTelegramChatId() == null || cfg.getTelegramChatId().isBlank())) {
                cfg.setTelegramChatId(chatId);
            }
            if (!botTokens.isEmpty()) {
                java.util.LinkedHashSet<String> merged = new java.util.LinkedHashSet<>(
                        cfg.getExtraTelegramBotTokens() != null ? cfg.getExtraTelegramBotTokens() : List.of()
                );
                for (String tok : botTokens) {
                    if (cfg.getTelegramBotToken() == null || cfg.getTelegramBotToken().isBlank()) {
                        cfg.setTelegramBotToken(tok);
                    } else if (!tok.equals(cfg.getTelegramBotToken().trim())) {
                        merged.add(tok);
                    }
                }
                cfg.setExtraTelegramBotTokens(new java.util.ArrayList<>(merged));
                cfg.setTelegramEnabled(true);
                activeExtras[0] = merged.size();
            }
        });

        return Map.of(
                "status", "ok",
                "moodleConnected", !moodleToken.isBlank(),
                "extraBotsCount", activeExtras[0]
        );
    }

    @GetMapping("/ioc/extension.zip")
    public ResponseEntity<byte[]> downloadChromeExtension() throws IOException {
        Path extDir = Path.of("chrome-extension");
        if (!Files.isDirectory(extDir)) {
            return ResponseEntity.notFound().build();
        }
        java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            for (String fileName : List.of("manifest.json", "content.js", "popup.html", "popup.js")) {
                Path file = extDir.resolve(fileName);
                if (Files.isRegularFile(file)) {
                    zos.putNextEntry(new ZipEntry("micampus-ioc-extension/" + fileName));
                    zos.write(Files.readAllBytes(file));
                    zos.closeEntry();
                }
            }
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"micampus-ioc-extension.zip\"")
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .body(baos.toByteArray());
    }

    @GetMapping("/subjects/{subjectId}/export-pdf")
    public ResponseEntity<byte[]> exportSubjectPdf(
            @PathVariable String subjectId,
            @RequestParam(required = false) String unit,
            @RequestParam(required = false) String lessonId,
            @RequestParam(value = "inline", defaultValue = "false") boolean inline
    ) throws IOException {
        CampusDatabase db = store.read(d -> d);
        Subject subject = db.getSubjects().stream()
                .filter(s -> s.getId().equals(subjectId) || (s.getCode() != null && s.getCode().equalsIgnoreCase(subjectId)))
                .findFirst()
                .orElse(null);
        if (subject == null) {
            return ResponseEntity.notFound().build();
        }
        List<Lesson> allSubjectLessons = db.getLessons().stream()
                .filter(l -> subject.getId().equals(l.getSubjectId()))
                .toList();

        byte[] pdfBytes = pdfExportService.exportLessonsToPdf(subject, unit, lessonId, allSubjectLessons);
        String slug = (subject.getCode() != null && !subject.getCode().isBlank() ? subject.getCode() : subject.getId())
                .toLowerCase().replaceAll("[^a-z0-9-_]", "-");
        String fileName = (lessonId != null && !lessonId.isBlank())
                ? slug + "-leccion.pdf"
                : (unit != null && !unit.isBlank() ? slug + "-unidad.pdf" : slug + "-libro.pdf");
        String disposition = (inline ? "inline" : "attachment") + "; filename=\"" + fileName + "\"";

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition)
                .contentType(MediaType.APPLICATION_PDF)
                .body(pdfBytes);
    }

    @GetMapping("/subjects/{subjectId}/export-diagrams-pdf")
    public ResponseEntity<byte[]> exportDiagramsPdf(@PathVariable String subjectId) throws IOException {
        CampusDatabase db = store.read(d -> d);
        Subject subject = db.getSubjects().stream()
                .filter(s -> s.getId().equals(subjectId) || (s.getCode() != null && s.getCode().equalsIgnoreCase(subjectId)))
                .findFirst()
                .orElse(null);
        if (subject == null) {
            return ResponseEntity.notFound().build();
        }
        List<Lesson> allSubjectLessons = db.getLessons().stream()
                .filter(l -> subject.getId().equals(l.getSubjectId()))
                .toList();
        byte[] pdfBytes = pdfExportService.exportDiagramsPdf(subject, allSubjectLessons);
        String slug = (subject.getCode() != null && !subject.getCode().isBlank() ? subject.getCode() : subject.getId())
                .toLowerCase().replaceAll("[^a-z0-9-_]", "-");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + slug + "-diagramas.pdf\"")
                .contentType(MediaType.APPLICATION_PDF)
                .body(pdfBytes);
    }

    @GetMapping("/subjects/{subjectId}/export-glossary-pdf")
    public ResponseEntity<byte[]> exportGlossaryPdf(
            @PathVariable String subjectId,
            @RequestParam(required = false) String unit,
            @RequestParam(value = "inline", defaultValue = "false") boolean inline
    ) throws IOException {
        CampusDatabase db = store.read(d -> d);
        Subject subject = db.getSubjects().stream()
                .filter(s -> s.getId().equals(subjectId) || (s.getCode() != null && s.getCode().equalsIgnoreCase(subjectId)))
                .findFirst()
                .orElse(null);
        if (subject == null) {
            return ResponseEntity.notFound().build();
        }
        List<Lesson> allSubjectLessons = db.getLessons().stream()
                .filter(l -> subject.getId().equals(l.getSubjectId()))
                .toList();
        byte[] pdfBytes = pdfExportService.exportGlossaryPdf(subject, unit, allSubjectLessons);
        String slug = (subject.getCode() != null && !subject.getCode().isBlank() ? subject.getCode() : subject.getId())
                .toLowerCase().replaceAll("[^a-z0-9-_]", "-");
        String fileName = (unit != null && !unit.isBlank()) ? slug + "-glosario-unidad.pdf" : slug + "-glosario.pdf";
        String disposition = (inline ? "inline" : "attachment") + "; filename=\"" + fileName + "\"";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition)
                .contentType(MediaType.APPLICATION_PDF)
                .body(pdfBytes);
    }

    @PostMapping("/subjects/{subjectId}/export-custom-pdf")
    public ResponseEntity<byte[]> exportCustomPdf(
            @PathVariable String subjectId,
            @RequestBody(required = false) Map<String, Object> body
    ) throws IOException {
        CampusDatabase db = store.read(d -> d);
        Subject resolved = db.getSubjects().stream()
                .filter(s -> s.getId().equals(subjectId)
                        || (s.getCode() != null && s.getCode().equalsIgnoreCase(subjectId))
                        || (s.getTitle() != null && s.getTitle().equalsIgnoreCase(subjectId)))
                .findFirst()
                .orElse(null);

        Subject subject = resolved;
        if (subject == null) {
            subject = new Subject();
            subject.setId(subjectId);
            subject.setCode(subjectId);
            subject.setTitle(body != null && body.get("title") != null ? String.valueOf(body.get("title")) : subjectId);
            if (body != null && body.get("color") != null) {
                subject.setColor(String.valueOf(body.get("color")));
            }
        }

        String mode = body != null && body.get("mode") != null ? String.valueOf(body.get("mode")).trim() : "book";
        String unit = body != null && body.get("unit") != null ? String.valueOf(body.get("unit")).trim() : null;
        if (unit != null && unit.isBlank()) unit = null;

        List<Lesson> lessonList = new java.util.ArrayList<>();
        if (body != null && body.get("lessons") instanceof List<?> rawLessons) {
            for (int i = 0; i < rawLessons.size(); i++) {
                if (rawLessons.get(i) instanceof Map<?, ?> m) {
                    Lesson l = new Lesson();
                    l.setId(m.get("id") != null ? String.valueOf(m.get("id")) : ("l-" + i));
                    l.setSubjectId(subject.getId());
                    l.setUnit(m.get("unit") != null ? String.valueOf(m.get("unit")) : "");
                    l.setTitle(m.get("title") != null ? String.valueOf(m.get("title")) : ("Tema " + (i + 1)));
                    l.setContent(m.get("content") != null ? String.valueOf(m.get("content")) : "");
                    lessonList.add(l);
                }
            }
        }
        if (lessonList.isEmpty() && resolved != null) {
            lessonList.addAll(db.getLessons().stream()
                    .filter(l -> resolved.getId().equals(l.getSubjectId()))
                    .toList());
        }

        byte[] pdfBytes = "glossary".equalsIgnoreCase(mode)
                ? pdfExportService.exportGlossaryPdf(subject, unit, lessonList)
                : pdfExportService.exportLessonsToPdf(subject, unit, null, lessonList);

        String slug = (subject.getCode() != null && !subject.getCode().isBlank() ? subject.getCode() : subject.getId())
                .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9-_]", "-");
        String fileName = slug + ("glossary".equalsIgnoreCase(mode) ? "-glosario.pdf" : "-temario.pdf");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileName + "\"")
                .contentType(MediaType.APPLICATION_PDF)
                .body(pdfBytes);
    }

    @PostMapping("/search/glossary")
    public ResponseEntity<Map<String, Object>> saveGlossaryConcepts(@RequestBody Map<String, String> payload)
            throws IOException {
        String rawText = payload != null ? payload.getOrDefault("rawText", "") : "";
        int start = rawText.indexOf('[');
        int end = rawText.lastIndexOf(']');
        if (start < 0 || end <= start) {
            return ResponseEntity.badRequest().body(Map.of(
                    "status", "error",
                    "message", "No se encontró un array JSON válido en la salida del agente Glosario."
            ));
        }
        String jsonSlice = rawText.substring(start, end + 1);
        List<Map<String, Object>> incoming = objectMapper.readValue(
                jsonSlice,
                new TypeReference<List<Map<String, Object>>>() {}
        );

        Path publicIndex = Path.of("frontend/public/data/search_index.json");
        Path staticIndex = Path.of("src/main/resources/static/data/search_index.json");
        Path source = Files.exists(publicIndex) ? publicIndex : staticIndex;
        if (!Files.exists(source)) {
            return ResponseEntity.status(404).body(Map.of(
                    "status", "error",
                    "message", "No se encontró search_index.json."
            ));
        }

        List<Map<String, Object>> current = objectMapper.readValue(
                Files.readString(source),
                new TypeReference<List<Map<String, Object>>>() {}
        );
        Map<String, Integer> idxById = new java.util.HashMap<>();
        for (int i = 0; i < current.size(); i++) {
            Object id = current.get(i).get("id");
            if (id != null) idxById.put(String.valueOf(id), i);
        }

        int added = 0;
        int updated = 0;
        for (Map<String, Object> item : incoming) {
            String id = String.valueOf(item.getOrDefault("id", "")).trim();
            if (id.isEmpty()) continue;
            item.putIfAbsent("type", "Glosario");
            if (idxById.containsKey(id)) {
                current.set(idxById.get(id), item);
                updated++;
            } else {
                idxById.put(id, current.size());
                current.add(item);
                added++;
            }
        }

        String outJson = objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(current);
        if (Files.exists(publicIndex.getParent())) Files.writeString(publicIndex, outJson);
        if (Files.exists(staticIndex.getParent())) Files.writeString(staticIndex, outJson);

        return ResponseEntity.ok(Map.of(
                "status", "ok",
                "added", added,
                "updated", updated,
                "total", current.size()
        ));
    }
}
