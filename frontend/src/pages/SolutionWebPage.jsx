import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import FlashcardDeck, { parseFlashcards } from '../components/subject/FlashcardDeck.jsx';
import StudyGuideViewer from '../components/subject/StudyGuideViewer.jsx';
import { getSubjectUrl } from '../utils/subjectRoutes';

const toSlug = (s) => (s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

/**
 * Página dedicada para visualizar la solución PDF convertida a web,
 * convertirla en cuestionario interactivo y trabajar sobre ella con la IA.
 */
export default function SolutionWebPage() {
  const { subjectSlug, solutionSlug } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [subjectId, setSubjectId] = useState(location.state?.subjectId || '');
  const [uploadId, setUploadId] = useState(location.state?.uploadId || '');
  const [taskTitle, setTaskTitle] = useState(
    location.state?.title || searchParams.get('title') || 'Solución'
  );

  const [loading, setLoading] = useState(false);
  const [fileTitle, setFileTitle] = useState('');
  const [storedName, setStoredName] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState('');
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizResult, setQuizResult] = useState(null);
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatOpen, setChatOpen] = useState(true);
  const [activeStudio, setActiveStudio] = useState(null);
  const [bibliotecaUrl, setBibliotecaUrl] = useState('');
  const chatEndRef = useRef(null);

  const parseJsonSafe = async (res) => {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
    }
  };

  const loadWebSolution = async (refresh = false, sId = subjectId, uId = uploadId) => {
    if (!sId || !uId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/uploads/${sId}/${uId}/web-solution${refresh ? '?refresh=true' : ''}`,
        { method: 'POST' }
      );
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || `No se pudo generar la solución web (HTTP ${res.status}).`);
      } else {
        setFileTitle(data.title || '');
        setMarkdown(data.markdown || '');
      }
    } catch (e) {
      setError(`Error de conexión: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const stateSId = location.state?.subjectId || '';
    const stateUId = location.state?.uploadId || '';

    fetch('/api/campus')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const subjects = data.subjects || [];
        const uploads = data.uploads || [];
        const tasks = data.tasks || [];

        const matchedSubject = subjects.find((s) =>
          s.id === (stateSId || subjectSlug) ||
          toSlug(s.slug) === subjectSlug ||
          toSlug(s.code) === subjectSlug ||
          toSlug(s.title) === subjectSlug
        );
        const resolvedSId = stateSId || matchedSubject?.id || subjectSlug;
        if (matchedSubject) {
          setBibliotecaUrl(`${getSubjectUrl(matchedSubject, data.groups || [])}/biblioteca`);
        }

        let matchedUpload = stateUId
          ? uploads.find((u) => u.id === stateUId)
          : uploads.find((u) => u.subjectId === resolvedSId && u.id === solutionSlug);

        let matchedTaskTitle = '';
        if (!matchedUpload) {
          const subjectTasks = tasks.filter((t) => t.subjectId === resolvedSId);
          const matchedTask = subjectTasks.find((t) => {
            const clean = (t.title || '').replace(/\s*\([^)]*%\s*AC\)/gi, '').trim();
            return toSlug(clean) === solutionSlug;
          });
          if (matchedTask) {
            matchedTaskTitle = (matchedTask.title || '').replace(/\s*\([^)]*%\s*AC\)/gi, '').trim();
            const eacMatch = matchedTaskTitle.match(/\b(EAC\s*\d+)\b/i);
            const eacSlug = eacMatch ? toSlug(eacMatch[1]) : '';
            matchedUpload = uploads.find((u) => {
              if (u.subjectId !== resolvedSId) return false;
              const fSlug = toSlug(u.folder);
              return fSlug.endsWith('-solucion') && (
                (eacSlug && fSlug === `${eacSlug}-solucion`) ||
                fSlug === `${solutionSlug}-solucion`
              );
            });
          }
        }

        if (!matchedUpload) {
          matchedUpload = uploads.find((u) =>
            u.subjectId === resolvedSId &&
            (toSlug(u.originalName) === solutionSlug || toSlug(u.folder) === `${solutionSlug}-solucion`)
          );
        }

        const resolvedUId = stateUId || matchedUpload?.id || solutionSlug;
        setSubjectId(resolvedSId);
        setUploadId(resolvedUId);
        if (matchedTaskTitle && !location.state?.title && !searchParams.get('title')) {
          setTaskTitle(matchedTaskTitle);
        }
        if (matchedUpload) {
          setStoredName(matchedUpload.storedName || '');
          setFileTitle((prev) => prev || matchedUpload.originalName || '');
        }
        loadWebSolution(false, resolvedSId, resolvedUId);
      })
      .catch(() => {
        if (active && stateSId && stateUId) {
          loadWebSolution(false, stateSId, stateUId);
        }
      });

    return () => { active = false; };
  }, [subjectSlug, solutionSlug]);

  const handleToQuiz = async () => {
    setQuizBusy(true);
    setError('');
    setQuizResult(null);
    try {
      const res = await fetch(`/api/uploads/${subjectId}/${uploadId}/to-quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `Quiz · ${taskTitle}`, count: 6 }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || `No se pudo crear el cuestionario (HTTP ${res.status}).`);
      } else {
        setQuizResult(data);
      }
    } catch (e) {
      setError(`Error al generar cuestionario: ${e.message}`);
    } finally {
      setQuizBusy(false);
    }
  };

  const handleAsk = async (promptText) => {
    const q = (promptText ?? question).trim();
    if (!q || aiBusy) return;
    const historySnapshot = chatMessages.map(({ role, content }) => ({ role, content }));
    setChatMessages((prev) => [...prev, { role: 'user', content: q }]);
    if (!promptText) setQuestion('');
    setAiBusy(true);
    setError('');
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    try {
      const res = await fetch(`/api/uploads/${subjectId}/${uploadId}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history: historySnapshot }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        const errMsg = data.error || `No se pudo consultar la IA (HTTP ${res.status}).`;
        setError(errMsg);
        setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${errMsg}`, isError: true }]);
      } else {
        setChatMessages((prev) => [...prev, { role: 'assistant', content: data.answer || '' }]);
      }
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
    } catch (e) {
      const errMsg = `Error al consultar IA: ${e.message}`;
      setError(errMsg);
      setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${errMsg}`, isError: true }]);
    } finally {
      setAiBusy(false);
    }
  };

  const handleGenerateStudio = async (studioType) => {
    if (aiBusy || !subjectId || !uploadId) return;
    const label = studioType === 'flashcards'
      ? '🃏 Generar Flashcards interactivas'
      : '📝 Generar Guía de estudio';
    setChatMessages((prev) => [...prev, { role: 'user', content: label }]);
    setAiBusy(true);
    setError('');
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    try {
      const res = await fetch(`/api/uploads/${subjectId}/${uploadId}/studio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: studioType }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        const errMsg = data.error || `No se pudo generar el recurso (HTTP ${res.status}).`;
        setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${errMsg}`, isError: true }]);
      } else {
        const artifact = studioType === 'flashcards'
          ? {
              type: 'flashcards',
              title: data.activity?.title || `Flashcards · ${taskTitle}`,
              cards: data.cards || parseFlashcards(data.activity?.content || ''),
            }
          : {
              type: 'resumen',
              title: data.activity?.title || `Guía de estudio · ${taskTitle}`,
              content: data.activity?.content || '',
            };
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: studioType === 'flashcards'
              ? `✅ **Flashcards listas** (${artifact.cards.length} tarjetas interactivas guardadas en **✨ Generadas**).`
              : `✅ **Guía de estudio lista** (guardada en **✨ Generadas**).`,
            studioArtifact: artifact,
          },
        ]);
        setActiveStudio(artifact);
      }
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
    } catch (e) {
      setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ Error: ${e.message}`, isError: true }]);
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: '960px', margin: '0 auto', padding: '1.5rem 1.25rem 3.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <button
            type="button"
            onClick={() => navigate(-1)}
            style={{
              border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
              color: 'var(--text-title)', borderRadius: '8px', padding: '0.35rem 0.75rem',
              fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', marginBottom: '0.65rem'
            }}
          >
            ← Volver a la asignatura
          </button>
          <h1 style={{ margin: 0, fontSize: '1.45rem', color: 'var(--text-title)' }}>
            ✨ Solución Web · {taskTitle}
          </h1>
          {fileTitle && (
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
              Archivo fuente: <code>{fileTitle}</code>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            disabled={loading || quizBusy || !markdown}
            onClick={handleToQuiz}
            style={{
              padding: '0.5rem 0.9rem', borderRadius: '10px', border: 'none',
              background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.85rem',
              cursor: quizBusy ? 'wait' : 'pointer', opacity: (!markdown || quizBusy) ? 0.65 : 1
            }}
          >
            {quizBusy ? '⏳ Creando Quiz...' : '🧠 Convertir en Cuestionario'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => loadWebSolution(true)}
            style={{
              padding: '0.5rem 0.85rem', borderRadius: '10px',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
              color: 'var(--text-title)', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
            }}
          >
            🔄 Regenerar
          </button>
          {storedName && (
            <a
              href={`/api/uploads/${subjectId}/${storedName}?inline=true`}
              target="_blank"
              rel="noreferrer"
              title="Abrir PDF original en una nueva pestaña (con opción de descargar o imprimir)"
              style={{
                padding: '0.5rem 0.85rem', borderRadius: '10px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.84rem', textDecoration: 'none'
              }}
            >
              📄 PDF original
            </a>
          )}
          {bibliotecaUrl && (
            <button
              type="button"
              onClick={() => navigate(bibliotecaUrl)}
              style={{
                padding: '0.5rem 0.85rem', borderRadius: '10px',
                border: '1px solid rgba(37, 99, 235, 0.35)', background: 'rgba(37, 99, 235, 0.08)',
                color: '#1d4ed8', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
              }}
            >
              📚 Enviar a la biblio
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c', fontSize: '0.9rem' }}>
          ⚠️ {error}
        </div>
      )}

      {quizBusy && (
        <div style={{
          padding: '0.85rem 1rem', borderRadius: '12px',
          background: 'rgba(124, 58, 237, 0.1)', border: '1px solid rgba(124, 58, 237, 0.28)',
          color: '#5b21b6', fontSize: '0.9rem', fontWeight: 600
        }}>
          ⏳ Ok, procesando petición para crear el cuestionario...
        </div>
      )}

      {quizResult && (
        <div style={{
          padding: '0.85rem 1rem', borderRadius: '12px',
          background: 'rgba(16, 185, 129, 0.12)', color: '#065f46',
          fontSize: '0.9rem', fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem'
        }}>
          <span>✅ Cuestionario <strong>{quizResult.title}</strong> ({quizResult.questions?.length || 0} preguntas) guardado en la pestaña <strong>Quiz</strong>.</span>
          <button
            type="button"
            onClick={() => navigate(`/asignatura/${subjectId}?tab=quiz`)}
            style={{
              padding: '0.35rem 0.75rem', borderRadius: '8px', border: 'none',
              background: '#059669', color: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
            }}
          >
            Ir a Quiz →
          </button>
        </div>
      )}

      <section
        className="solution-web-md"
        style={{
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '16px', padding: '1.5rem 1.75rem',
          fontSize: '0.96rem', lineHeight: 1.7, color: 'var(--text-main)',
          boxShadow: '0 4px 18px rgba(0,0,0,0.04)'
        }}
      >
        <style>{`
          .solution-web-md h2, .solution-web-md h3 {
            margin: 1.35rem 0 0.55rem 0;
            color: var(--text-title);
            line-height: 1.35;
          }
          .solution-web-md h2:first-child, .solution-web-md h3:first-child {
            margin-top: 0;
          }
          .solution-web-md p {
            margin: 0.45rem 0 0.75rem 0;
          }
          .solution-web-md ul, .solution-web-md ol {
            margin: 0.45rem 0 0.9rem 0;
            padding-left: 1.35rem;
            display: flex;
            flex-direction: column;
            gap: 0.35rem;
          }
          .solution-web-md hr {
            border: none;
            border-top: 1px solid var(--border-subtle);
            margin: 1.25rem 0;
          }
          .solution-web-md blockquote {
            margin: 0.65rem 0 0.25rem 0;
            padding: 0.65rem 0.95rem;
            border-left: 4px solid #16a34a;
            background: rgba(22, 163, 74, 0.08);
            border-radius: 0 8px 8px 0;
            color: var(--text-title);
          }
          .solution-web-md blockquote p {
            margin: 0;
          }
        `}</style>
        {loading ? (
          <div style={{ color: 'var(--text-muted)', padding: '2.5rem 0', textAlign: 'center' }}>
            ⏳ Leyendo el PDF y convirtiendo la solución a formato web con IA...
          </div>
        ) : markdown ? (
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
        ) : (
          <div style={{ color: 'var(--text-muted)' }}>Sin contenido generado todavía.</div>
        )}
      </section>

      {markdown && !chatOpen && (
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          style={{
            position: 'fixed',
            right: '1.25rem',
            bottom: '1.25rem',
            zIndex: 1200,
            padding: '0.75rem 1.15rem',
            borderRadius: '999px',
            border: 'none',
            background: '#2563eb',
            color: '#fff',
            fontWeight: 700,
            fontSize: '0.9rem',
            boxShadow: '0 10px 28px rgba(37, 99, 235, 0.35)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}
        >
          <span>💬 Chat IA</span>
          {chatMessages.length > 0 && (
            <span style={{
              background: 'rgba(255,255,255,0.22)',
              borderRadius: '999px',
              padding: '0.1rem 0.45rem',
              fontSize: '0.75rem'
            }}>
              {chatMessages.length}
            </span>
          )}
        </button>
      )}

      {markdown && chatOpen && (
        <aside style={{
          position: 'fixed',
          right: '1.25rem',
          bottom: '1.25rem',
          width: 'min(420px, calc(100vw - 2rem))',
          maxHeight: '72vh',
          zIndex: 1200,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '18px',
          padding: '1rem 1.1rem',
          boxShadow: '0 18px 48px rgba(15, 23, 42, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.7rem'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <h2 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--text-title)' }}>
              💬 Chat IA sobre esta solución
            </h2>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => setChatMessages([])}
                  title="Limpiar chat"
                  style={{
                    padding: '0.25rem 0.5rem', borderRadius: '8px',
                    border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                    color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer'
                  }}
                >
                  🗑️
                </button>
              )}
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                title="Minimizar chat"
                style={{
                  padding: '0.25rem 0.55rem', borderRadius: '8px',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                  color: 'var(--text-title)', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer'
                }}
              >
                —
              </button>
            </div>
          </div>

          <div style={{
            display: 'flex', flexDirection: 'column', gap: '0.6rem',
            flex: 1, minHeight: '140px', maxHeight: '320px', overflowY: 'auto', padding: '0.65rem',
            borderRadius: '12px', background: 'var(--bg-page)',
            border: '1px solid var(--border-subtle)'
          }}>
            {chatMessages.length === 0 && !aiBusy && (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center', padding: '0.6rem 0.4rem' }}>
                Pregúntame cualquier duda, pídeme resúmenes, flashcards o un cuestionario. Lo generado se guarda en <strong>✨ Generadas</strong>.
              </div>
            )}
            {chatMessages.map((msg, idx) => {
              const detectedCards = (!msg.studioArtifact && msg.role === 'assistant')
                ? parseFlashcards(msg.content)
                : [];
              return (
                <div
                  key={idx}
                  style={{
                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: msg.role === 'user' ? '85%' : '94%',
                    padding: '0.6rem 0.85rem',
                    borderRadius: msg.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    background: msg.role === 'user'
                      ? '#2563eb'
                      : (msg.isError ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-card)'),
                    color: msg.role === 'user' ? '#fff' : (msg.isError ? '#b91c1c' : 'var(--text-main)'),
                    border: msg.role === 'user' ? 'none' : '1px solid var(--border-subtle)',
                    fontSize: '0.85rem',
                    lineHeight: 1.5
                  }}
                >
                  {msg.role === 'user' ? (
                    <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                  ) : (
                    <>
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      {msg.studioArtifact && (
                        <button
                          type="button"
                          onClick={() => setActiveStudio(msg.studioArtifact)}
                          style={{
                            marginTop: '0.45rem', width: '100%', padding: '0.5rem 0.75rem',
                            borderRadius: '10px', border: 'none',
                            background: msg.studioArtifact.type === 'flashcards' ? '#7c3aed' : '#059669',
                            color: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
                          }}
                        >
                          {msg.studioArtifact.type === 'flashcards'
                            ? `🃏 Abrir Flashcards (${msg.studioArtifact.cards?.length || 0})`
                            : '📝 Abrir Guía de estudio'}
                        </button>
                      )}
                      {detectedCards.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveStudio({ type: 'flashcards', title: `Flashcards · ${taskTitle}`, cards: detectedCards })}
                          style={{
                            marginTop: '0.45rem', width: '100%', padding: '0.45rem 0.75rem',
                            borderRadius: '10px', border: 'none',
                            background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer'
                          }}
                        >
                          🃏 Abrir como Flashcards interactivas ({detectedCards.length})
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            {aiBusy && (
              <div style={{
                alignSelf: 'flex-start',
                padding: '0.6rem 0.85rem', borderRadius: '14px 14px 14px 4px',
                background: 'rgba(37, 99, 235, 0.08)', border: '1px solid rgba(37, 99, 235, 0.25)',
                color: '#1d4ed8', fontSize: '0.84rem', fontWeight: 600
              }}>
                ⏳ Ok, procesando petición...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleGenerateStudio('resumen')}
              style={{
                padding: '0.28rem 0.65rem', borderRadius: '999px',
                border: '1px solid rgba(5, 150, 105, 0.35)', background: 'rgba(5, 150, 105, 0.1)',
                color: '#047857', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer'
              }}
            >
              📝 Guía de estudio
            </button>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleGenerateStudio('flashcards')}
              style={{
                padding: '0.28rem 0.65rem', borderRadius: '999px',
                border: '1px solid rgba(124, 58, 237, 0.35)', background: 'rgba(124, 58, 237, 0.1)',
                color: '#6d28d9', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer'
              }}
            >
              🃏 Flashcards
            </button>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleAsk('Crea 5 preguntas trampa de repaso basadas en esto.')}
              style={{
                padding: '0.28rem 0.65rem', borderRadius: '999px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                color: 'var(--text-title)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer'
              }}
            >
              🎯 5 trampa
            </button>
          </div>

          <form onSubmit={(e) => { e.preventDefault(); handleAsk(); }} style={{ display: 'flex', gap: '0.45rem' }}>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Escribe en el chat..."
              style={{
                flex: 1, minWidth: 0, padding: '0.55rem 0.8rem', borderRadius: '10px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-page)',
                color: 'var(--text-title)', fontSize: '0.85rem'
              }}
            />
            <button
              type="submit"
              disabled={aiBusy || !question.trim()}
              style={{
                padding: '0.55rem 0.95rem', borderRadius: '10px', border: 'none',
                background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: '0.84rem',
                cursor: aiBusy ? 'wait' : 'pointer'
              }}
            >
              {aiBusy ? '⏳' : 'Enviar'}
            </button>
          </form>
        </aside>
      )}

      {activeStudio && (
        <div
          onClick={() => setActiveStudio(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1350,
            background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(760px, 100%)', maxHeight: '88vh', overflowY: 'auto',
              background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
              borderRadius: '18px', padding: '1.35rem 1.5rem',
              boxShadow: '0 24px 60px rgba(0,0,0,0.28)',
              display: 'flex', flexDirection: 'column', gap: '1rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--text-title)' }}>
                {activeStudio.type === 'flashcards' ? '🃏' : '📝'} {activeStudio.title}
              </h3>
              <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                {bibliotecaUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStudio(null);
                      navigate(bibliotecaUrl);
                    }}
                    style={{
                      padding: '0.35rem 0.75rem', borderRadius: '8px',
                      border: 'none', background: '#2563eb',
                      color: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer'
                    }}
                  >
                    📚 Enviar a la biblio
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStudio(null)}
                  style={{
                    padding: '0.35rem 0.7rem', borderRadius: '8px',
                    border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                    color: 'var(--text-title)', fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
            {activeStudio.type === 'flashcards' ? (
              <FlashcardDeck cards={activeStudio.cards || []} title={activeStudio.title} />
            ) : (
              <StudyGuideViewer content={activeStudio.content || ''} />
            )}
          </div>
        </div>
      )}
    </main>
  );
}
