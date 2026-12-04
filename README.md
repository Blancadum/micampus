# 🎓 MiCampus (Edición Java + React)

Plataforma personal de estudio para organizar asignaturas del IOC, temarios interactivos, entregas (EACs / PAFs), calendarios, apuntes normalizados, agentes de IA y el bot **Sensei (`@MiCampusBot`)** conectado en tiempo real con **IOC Tracker**.

---

## 🚀 Producción (Oracle Cloud)

- **URL:** `https://82.70.94.32.sslip.io` (reverse proxy Caddy → contenedor `micampus` en `:8090`).
- **Base de datos:** SQLite persistente en `./micampus-data/micampus.db`.
- **Despliegue:** `docker compose up -d --build` (y automático al hacer `push` a `main` mediante `.github/workflows/deploy.yml`).

### Variables de entorno (`.env` en servidor)

| Variable | Descripción |
| --- | --- |
| `MICAMPUS_PORT` | Puerto HTTP expuesto (por defecto `80` / `8090` interno) |
| `MICAMPUS_SESSION_SECRET` | Secreto para firmar cookies de sesión `HttpOnly` |
| `MICAMPUS_CORS_ORIGINS` | Orígenes permitidos para CORS |
| `MICAMPUS_BRIDGE_SECRET` | Secreto compartido (`X-Bridge-Secret`) con **IOC Tracker** |
| `IOC_TRACKER_URL` | Endpoint interno de snapshot en vivo (`https://ioc.82.70.94.32.sslip.io/api/worker/internal/ioc-snapshot`) |
| `MICAMPUS_SMTP_*` | Configuración SMTP opcional para recuperación de contraseña |

---

## 💻 Desarrollo local

```bash
# 1. Backend (Spring Boot en :8090)
mvn spring-boot:run

# 2. Frontend (Vite en :5173, en otra terminal)
cd frontend && npm run dev

# 3. Tests y empaquetado
mvn -q clean package
```

> Al ejecutar `npm run build` dentro de `frontend/`, los JSON de `frontend/public/data/ioc/gestion/*.json` se copian automáticamente a `src/main/resources/static/data/ioc/gestion/`.

---

## 🛠️ Stack y arquitectura

- **Backend:** Java 17, Spring Boot 3.4.0, SQLite (`micampus-data/micampus.db`), Apache PDFBox 3.0.3 (`pom.xml`).
- **Frontend:** React 19, Vite 6, React Router 7 (`frontend/`).
- **Sensei (`@MiCampusBot`):** Bot de Telegram con formato HTML, historial persistente en SQLite, cálculo de media provisional AC sobre 10 sin PAF y modificación directa de la base de datos en lenguaje natural (completar/crear/reprogramar/calificar/borrar entregas y lecciones).

---

## 🧠 Asistentes y agentes de IA

```text
                        ┌─────────────────────────────────────────┐
                        │             TÚ (MiCampus / Telegram)     │
                        └───────────────┬─────────────────────────┘
                                        │
           ┌────────────────────────────┴────────────────────────────┐
           ▼                                                         ▼
┌─────────────────────────────────────┐       ┌─────────────────────────────────────┐
│        🧠 SENSEI NORMAL              │       │   🛠️ AGENTES DE ASIGNATURA          │
│   (Chat general + Bot Telegram)     │       │   (Modal "Mejora de Temario")       │
│   -> AiAssistantService.java        │       │   -> AiAgentOrchestrator.java       │
└──────────────────┬──────────────────┘       └──────────────────┬──────────────────┘
                   │                                             │
        Recibe TODO esto:                             Se divide según el agente:
        ├─ 📚 MiCampus DB                             ├─ 🔍 Auditor / ✍️ Escritor / 🎨 Estilista
        │   ├─ Notas y media AC (sin PAF)             │   └─ Trabajan con tus PDFs y temario
        │   ├─ Entregas pendientes + gradeDate        ├─ 📖 Glosario / 🎓 Tutor de EACs
        │   └─ Muestra de lecciones                   │   └─ Conceptos y ayuda sobre documentos
        └─ 🔄 IOC Tracker (en vivo)                   └─ 🧠 Sensei Agenda (sensei-agenda)
            ├─ Notas provisionales Moodle IOC             └─ Lee SOLO el radar de fechas:
            ├─ Entregas To-Do IOC                            overdue, urgent, upcoming y gradeDate
            └─ Últimos avisos / foros IOC                    (NO recibe tus notas ni IOC Tracker)
```

---

## 🔌 Puente interno con IOC Tracker

- `POST /api/internal/ioc-bridge` — Recibe notas y entregas To-Do sincronizadas desde `ioc-tracker-worker` (emparejando usuario por `email` / `username`).
- `POST /api/internal/ai-chat` — Expone el motor de IA configurado por cada usuario (`user_configs`) a los bots de IOC Tracker (`@NotaNueva_bot` y `avisos_bot`).
- `AiAssistantService` → consulta `IOC_TRACKER_URL` (con caché de 60 s) para dar a Sensei contexto en vivo de Moodle IOC.
