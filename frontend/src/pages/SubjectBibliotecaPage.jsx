import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getSubjectUrl, resolveSubjectFromParams } from '../utils/subjectRoutes';
import FlashcardDeck, { parseFlashcards } from '../components/subject/FlashcardDeck.jsx';

/**
 * Landing de Biblioteca estilo NotebookLM por asignatura:
 * - Izquierda: Fuentes (PDFs subidos y temas del libro) seleccionables + subida directa.
 * - Centro: Chat conversacional con la IA basado en las fuentes seleccionadas.
 * - Derecha: Studio (Flashcards interactivas, Guía de estudio, Cuestionario) e historial generado.
 */
export default function SubjectBibliotecaPage() {
  const { groupSlug, subjectSlug } = useParams();
  const navigate = useNavigate();

  const [campus, setCampus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedUploadIds, setSelectedUploadIds] = useState([]);
  const [selectedLessonIds, setSelectedLessonIds] = useState([]);
  const [uploading, setUploading] = useState(false);

  const [chatMessages, setChatMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeStudio, setActiveStudio] = useState(null);
  const [quizNotice, setQuizNotice] = useState(null);
  const [quizCount, setQuizCount] = useState(8);
  const [quizMode, setQuizMode] = useState('repaso');
  const [enrichBusyId, setEnrichBusyId] = useState('');
  const [activeQuizId, setActiveQuizId] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [missedReviewBusy, setMissedReviewBusy] = useState(false);
  const chatEndRef = useRef(null);

  const loadCampus = async () => {
    try {
      const res = await fetch('/api/campus');
      if (res.ok) {
        const data = await res.json();
        setCampus(data);
        return data;
      }
    } finally {
      setLoading(false);
    }
    return null;
  };

  useEffect(() => {
    loadCampus();
  }, [groupSlug, subjectSlug]);

  const subject = useMemo(() => {
    if (!campus) return null;
    return resolveSubjectFromParams(
      { groupSlug: groupSlug || 'ioc', subjectSlug },
      campus.subjects || [],
      campus.groups || []
    );
  }, [campus, groupSlug, subjectSlug]);

  const uploads = useMemo(
    () => (campus?.uploads || []).filter((u) => u.subjectId === subject?.id),
    [campus, subject]
  );

  const lessons = useMemo(
    () => (campus?.lessons || []).filter((l) => l.subjectId === subject?.id),
    [campus, subject]
  );

  const activities = useMemo(
    () => (campus?.generatedActivities || []).filter((a) => a.subjectId === subject?.id),
    [campus, subject]
  );

  const quizzes = useMemo(
    () => (campus?.quizzes || []).filter((q) => q.subjectId === subject?.id),
    [campus, subject]
  );

  // Auto-select all uploaded PDFs on first load
  useEffect(() => {
    if (uploads.length > 0 && selectedUploadIds.length === 0 && selectedLessonIds.length === 0) {
      setSelectedUploadIds(uploads.slice(0, 4).map((u) => u.id));
    }
  }, [uploads.length]);

  const parseJsonSafe = async (res) => {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
    }
  };

  const toggleId = (setter, id) => {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleUploadSource = async (file) => {
    if (!file || !subject) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'biblioteca');
      const res = await fetch(`/api/subjects/${subject.id}/uploads`, { method: 'POST', body: formData });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || 'No se pudo subir el archivo.');
      } else {
        await loadCampus();
        if (data.id) {
          setSelectedUploadIds((prev) => [...new Set([...prev, data.id])]);
        }
      }
    } catch (e) {
      setError(`Error subiendo fuente: ${e.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleAsk = async (promptText) => {
    const q = (promptText ?? question).trim();
    if (!q || aiBusy || !subject) return;
    const historySnapshot = chatMessages.map(({ role, content }) => ({ role, content }));
    setChatMessages((prev) => [...prev, { role: 'user', content: q }]);
    if (!promptText) setQuestion('');
    setAiBusy(true);
    setError('');
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    try {
      const res = await fetch(`/api/subjects/${subject.id}/notebook/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          history: historySnapshot,
          uploadIds: selectedUploadIds,
          lessonIds: selectedLessonIds,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        const errMsg = data.error || `Error al consultar la biblioteca (HTTP ${res.status}).`;
        setError(errMsg);
        setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${errMsg}`, isError: true }]);
      } else {
        setChatMessages((prev) => [...prev, { role: 'assistant', content: data.answer || '' }]);
        await loadCampus();
      }
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
    } catch (e) {
      setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${e.message}`, isError: true }]);
    } finally {
      setAiBusy(false);
    }
  };

  const handleStudio = async (type) => {
    if (aiBusy || !subject) return;
    setAiBusy(true);
    setError('');
    setQuizNotice(null);
    const label = type === 'flashcards'
      ? '🃏 Generar Flashcards interactivas'
      : type === 'quiz'
      ? '🧠 Generar Cuestionario interactivo'
      : '📝 Generar Guía de estudio';
    setChatMessages((prev) => [...prev, { role: 'user', content: label }]);
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);

    try {
      if (type === 'quiz') {
        const res = await fetch(`/api/subjects/${subject.id}/notebook/to-quiz`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: `Quiz Biblioteca · ${subject.code || subject.title}`,
            count: quizCount,
            mode: quizMode,
            uploadIds: selectedUploadIds,
            lessonIds: selectedLessonIds,
          }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${data.error || 'No se pudo crear el quiz.'}`, isError: true }]);
        } else {
          setQuizNotice(data);
          setChatMessages((prev) => [...prev, {
            role: 'assistant',
            content: `✅ Cuestionario **${data.title}** (${data.questions?.length || 0} preguntas) creado y guardado en **Quiz**.`
          }]);
          await loadCampus();
        }
      } else {
        const res = await fetch(`/api/subjects/${subject.id}/notebook/studio`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type,
            uploadIds: selectedUploadIds,
            lessonIds: selectedLessonIds,
          }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${data.error || 'No se pudo generar el recurso.'}`, isError: true }]);
        } else {
          const artifact = type === 'flashcards'
            ? {
                type: 'flashcards',
                title: data.activity?.title || 'Flashcards · Biblioteca',
                cards: data.cards || parseFlashcards(data.activity?.content || ''),
              }
            : {
                type: 'resumen',
                title: data.activity?.title || 'Guía de estudio · Biblioteca',
                content: data.activity?.content || '',
              };
          setChatMessages((prev) => [...prev, {
            role: 'assistant',
            content: type === 'flashcards'
              ? `✅ **Flashcards listas** (${artifact.cards.length} tarjetas interactivas).`
              : `✅ **Guía de estudio lista** y guardada en tu biblioteca.`,
            studioArtifact: artifact,
          }]);
          setActiveStudio(artifact);
          await loadCampus();
        }
      }
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
    } catch (e) {
      setChatMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${e.message}`, isError: true }]);
    } finally {
      setAiBusy(false);
    }
  };

  const handleEnrichQuiz = async (quizId, action) => {
    if (!subject || enrichBusyId) return;
    setEnrichBusyId(`${quizId}-${action}`);
    setError('');
    try {
      const res = await fetch(`/api/subjects/${subject.id}/notebook/quizzes/${quizId}/enrich`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          count: 5,
          uploadIds: selectedUploadIds,
          lessonIds: selectedLessonIds,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || 'No se pudo enriquecer el cuestionario.');
      } else {
        setQuizNotice(data);
        await loadCampus();
      }
    } catch (e) {
      setError(`Error enriqueciendo cuestionario: ${e.message}`);
    } finally {
      setEnrichBusyId('');
    }
  };

  const handleReviewMissed = async (quiz, type) => {
    if (!subject || missedReviewBusy || !quiz?.questions) return;
    const missed = quiz.questions.filter((q, idx) => {
      const chosen = quizAnswers[`${quiz.id}-${idx}`];
      return chosen !== undefined && chosen !== q.correctIndex;
    });
    if (missed.length === 0) return;

    const missedText = missed
      .map((q, i) => `${i + 1}. ${q.question}\nRespuesta correcta: ${q.options?.[q.correctIndex] || ''}\nExplicación: ${q.explanation || ''}`)
      .join('\n\n');

    setMissedReviewBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/subjects/${subject.id}/notebook/review-missed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          title: `Repaso fallos · ${quiz.title}`,
          missedText,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || 'No se pudo generar el repaso de fallos.');
      } else {
        await loadCampus();
        if (type === 'flashcards') {
          setActiveStudio({
            type: 'flashcards',
            title: data.activity?.title || 'Repaso de fallos · Flashcards',
            cards: data.cards || parseFlashcards(data.activity?.content || ''),
          });
        } else {
          setQuizNotice(data);
          setActiveQuizId(data.id);
        }
      }
    } catch (e) {
      setError(`Error creando repaso de fallos: ${e.message}`);
    } finally {
      setMissedReviewBusy(false);
    }
  };

  if (loading) {
    return <main style={{ maxWidth: '1280px', margin: '0 auto', padding: '2rem', color: 'var(--text-muted)' }}>⏳ Cargando Biblioteca NotebookLM...</main>;
  }

  if (!subject) {
    return (
      <main style={{ maxWidth: '900px', margin: '0 auto', padding: '2rem' }}>
        <p>Asignatura no encontrada.</p>
        <button type="button" onClick={() => navigate('/')}>← Volver al inicio</button>
      </main>
    );
  }

  const subjectBaseUrl = getSubjectUrl(subject, campus?.groups || []);
  const accent = subject.accentColor || '#2563eb';
  const activeCount = selectedUploadIds.length + selectedLessonIds.length;

  return (
    <main style={{ maxWidth: '1320px', margin: '0 auto', padding: '1.25rem 1.25rem 3rem', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <button
            type="button"
            onClick={() => navigate(subjectBaseUrl)}
            style={{
              border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
              color: 'var(--text-title)', borderRadius: '8px', padding: '0.35rem 0.75rem',
              fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', marginBottom: '0.5rem'
            }}
          >
            ← Volver a {subject.title}
          </button>
          <h1 style={{ margin: 0, fontSize: '1.5rem', color: 'var(--text-title)' }}>
            📚 Biblioteca & NotebookLM · {subject.title}
          </h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            Selecciona fuentes de tu asignatura, chatea con ellas y genera Flashcards, Guías de estudio o Cuestionarios.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => navigate(`${subjectBaseUrl}?tab=quizzes`)}
            style={{
              padding: '0.5rem 0.9rem', borderRadius: '10px',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
              color: 'var(--text-title)', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
            }}
          >
            🧠 Ver Quizzes ({quizzes.length})
          </button>
          <button
            type="button"
            onClick={() => navigate(`${subjectBaseUrl}?tab=generated`)}
            style={{
              padding: '0.5rem 0.9rem', borderRadius: '10px', border: 'none',
              background: accent, color: '#fff', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
            }}
          >
            ✨ Ver Generadas ({quizzes.length + activities.length})
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '0.8rem 1rem', borderRadius: '12px', background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c', fontSize: '0.88rem' }}>
          ⚠️ {error}
        </div>
      )}

      {quizNotice && (
        <div style={{
          padding: '0.8rem 1rem', borderRadius: '12px',
          background: 'rgba(16, 185, 129, 0.12)', color: '#065f46',
          fontSize: '0.88rem', fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem'
        }}>
          <span>✅ Cuestionario <strong>{quizNotice.title}</strong> ({quizNotice.questions?.length || 0} preguntas) listo.</span>
          <button
            type="button"
            onClick={() => navigate(`${subjectBaseUrl}?tab=quizzes`)}
            style={{ padding: '0.35rem 0.75rem', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
          >
            Practicar ahora →
          </button>
        </div>
      )}

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
        gap: '1rem',
        alignItems: 'start'
      }}>
        {/* Columna 1: Fuentes */}
        <aside style={{
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '16px', padding: '1rem 1.1rem',
          display: 'flex', flexDirection: 'column', gap: '0.75rem'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-title)' }}>
              🗂️ Fuentes ({activeCount})
            </h2>
            <label style={{
              padding: '0.32rem 0.68rem', borderRadius: '8px',
              border: `1px dashed ${accent}`, background: `${accent}14`,
              color: accent, fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer'
            }}>
              {uploading ? '⏳ Subiendo...' : '📤 Subir fuente'}
              <input
                type="file"
                hidden
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  handleUploadSource(file);
                }}
              />
            </label>
          </div>

          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            PDFs y entregas ({uploads.length})
          </div>
          {uploads.length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No hay PDFs subidos aún.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '220px', overflowY: 'auto' }}>
              {uploads.map((u) => {
                const checked = selectedUploadIds.includes(u.id);
                return (
                  <div
                    key={u.id}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem',
                      padding: '0.45rem 0.6rem', borderRadius: '10px',
                      background: checked ? `${accent}12` : 'var(--bg-page)',
                      border: `1px solid ${checked ? accent : 'var(--border-subtle)'}`,
                      fontSize: '0.82rem'
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flex: 1, minWidth: 0, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleId(setSelectedUploadIds, u.id)}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-title)', fontWeight: checked ? 700 : 500 }}>
                        {u.originalName}
                      </span>
                    </label>
                    <a
                      href={`/api/uploads/${subject.id}/${u.storedName}?inline=true`}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir PDF en pestaña nueva"
                      style={{ textDecoration: 'none', fontSize: '0.85rem' }}
                    >
                      📄
                    </a>
                  </div>
                );
              })}
            </div>
          )}

          {lessons.length > 0 && (
            <>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginTop: '0.35rem' }}>
                Temario ({lessons.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '200px', overflowY: 'auto' }}>
                {lessons.map((l) => {
                  const checked = selectedLessonIds.includes(l.id);
                  return (
                    <label
                      key={l.id}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '0.45rem',
                        padding: '0.4rem 0.6rem', borderRadius: '10px',
                        background: checked ? `${accent}12` : 'var(--bg-page)',
                        border: `1px solid ${checked ? accent : 'var(--border-subtle)'}`,
                        fontSize: '0.8rem', cursor: 'pointer', color: 'var(--text-title)'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleId(setSelectedLessonIds, l.id)}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {l.title}
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </aside>

        {/* Columna 2: Chat NotebookLM */}
        <section style={{
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '16px', padding: '1rem 1.15rem',
          display: 'flex', flexDirection: 'column', gap: '0.75rem',
          minHeight: '480px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-title)' }}>
              💬 Chat con tus fuentes
            </h2>
            {chatMessages.length > 0 && (
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => setChatMessages([])}
                style={{
                  padding: '0.28rem 0.6rem', borderRadius: '8px',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                  color: 'var(--text-muted)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer'
                }}
              >
                🗑️ Limpiar
              </button>
            )}
          </div>

          <div style={{
            display: 'flex', flexDirection: 'column', gap: '0.6rem',
            flex: 1, minHeight: '300px', maxHeight: '440px', overflowY: 'auto',
            padding: '0.75rem', borderRadius: '12px',
            background: 'var(--bg-page)', border: '1px solid var(--border-subtle)'
          }}>
            {chatMessages.length === 0 && !aiBusy && (
              <div style={{ fontSize: '0.86rem', color: 'var(--text-muted)', textAlign: 'center', margin: 'auto 0', padding: '1rem' }}>
                Marca las fuentes a la izquierda y pregúntame lo que quieras sobre ellas, o usa los botones del <strong>Studio</strong> a la derecha.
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
                    maxWidth: msg.role === 'user' ? '84%' : '94%',
                    padding: '0.65rem 0.9rem',
                    borderRadius: msg.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    background: msg.role === 'user'
                      ? '#2563eb'
                      : (msg.isError ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-card)'),
                    color: msg.role === 'user' ? '#fff' : (msg.isError ? '#b91c1c' : 'var(--text-main)'),
                    border: msg.role === 'user' ? 'none' : '1px solid var(--border-subtle)',
                    fontSize: '0.88rem',
                    lineHeight: 1.55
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
                            marginTop: '0.5rem', width: '100%', padding: '0.5rem 0.75rem',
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
                          onClick={() => setActiveStudio({ type: 'flashcards', title: `Flashcards · ${subject.title}`, cards: detectedCards })}
                          style={{
                            marginTop: '0.5rem', width: '100%', padding: '0.45rem 0.75rem',
                            borderRadius: '10px', border: 'none',
                            background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer'
                          }}
                        >
                          🃏 Abrir como Flashcards ({detectedCards.length})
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
                padding: '0.65rem 0.9rem', borderRadius: '14px 14px 14px 4px',
                background: 'rgba(37, 99, 235, 0.08)', border: '1px solid rgba(37, 99, 235, 0.25)',
                color: '#1d4ed8', fontSize: '0.86rem', fontWeight: 600
              }}>
                ⏳ Ok, procesando petición...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); handleAsk(); }} style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Pregunta sobre las fuentes seleccionadas..."
              style={{
                flex: 1, minWidth: 0, padding: '0.62rem 0.85rem', borderRadius: '10px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-page)',
                color: 'var(--text-title)', fontSize: '0.88rem'
              }}
            />
            <button
              type="submit"
              disabled={aiBusy || !question.trim()}
              style={{
                padding: '0.62rem 1.05rem', borderRadius: '10px', border: 'none',
                background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: '0.86rem',
                cursor: aiBusy ? 'wait' : 'pointer'
              }}
            >
              {aiBusy ? '⏳' : 'Enviar'}
            </button>
          </form>
        </section>

        {/* Columna 3: Studio NotebookLM */}
        <aside style={{
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '16px', padding: '1rem 1.1rem',
          display: 'flex', flexDirection: 'column', gap: '0.75rem'
        }}>
          <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-title)' }}>
            ✨ Studio NotebookLM
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleStudio('flashcards')}
              style={{
                padding: '0.75rem 0.6rem', borderRadius: '12px',
                border: '1px solid rgba(124, 58, 237, 0.35)', background: 'rgba(124, 58, 237, 0.08)',
                color: '#6d28d9', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', textAlign: 'left'
              }}
            >
              🃏 Flashcards
              <div style={{ fontSize: '0.72rem', fontWeight: 500, opacity: 0.85, marginTop: '0.15rem' }}>Mazo volteable</div>
            </button>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleStudio('resumen')}
              style={{
                padding: '0.75rem 0.6rem', borderRadius: '12px',
                border: '1px solid rgba(5, 150, 105, 0.35)', background: 'rgba(5, 150, 105, 0.08)',
                color: '#047857', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', textAlign: 'left'
              }}
            >
              📝 Guía estudio
              <div style={{ fontSize: '0.72rem', fontWeight: 500, opacity: 0.85, marginTop: '0.15rem' }}>Resumen y clave</div>
            </button>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleStudio('quiz')}
              style={{
                padding: '0.75rem 0.6rem', borderRadius: '12px',
                border: '1px solid rgba(37, 99, 235, 0.35)', background: 'rgba(37, 99, 235, 0.08)',
                color: '#1d4ed8', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', textAlign: 'left'
              }}
            >
              🧠 Cuestionario
              <div style={{ fontSize: '0.72rem', fontWeight: 500, opacity: 0.85, marginTop: '0.15rem' }}>Test interactivo</div>
            </button>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => handleAsk('Crea 5 preguntas trampa de examen basadas en las fuentes seleccionadas.')}
              style={{
                padding: '0.75rem 0.6rem', borderRadius: '12px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', textAlign: 'left'
              }}
            >
              🎯 5 trampa
              <div style={{ fontSize: '0.72rem', fontWeight: 500, opacity: 0.85, marginTop: '0.15rem' }}>Repaso rápido</div>
            </button>
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={quizCount}
              onChange={(e) => setQuizCount(Number(e.target.value))}
              style={{
                flex: 1, padding: '0.35rem 0.5rem', borderRadius: '8px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-page)',
                color: 'var(--text-title)', fontSize: '0.76rem', fontWeight: 600
              }}
            >
              <option value={5}>5 preguntas</option>
              <option value={8}>8 preguntas</option>
              <option value={12}>12 preguntas</option>
            </select>
            <select
              value={quizMode}
              onChange={(e) => setQuizMode(e.target.value)}
              style={{
                flex: 1, padding: '0.35rem 0.5rem', borderRadius: '8px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-page)',
                color: 'var(--text-title)', fontSize: '0.76rem', fontWeight: 600
              }}
            >
              <option value="repaso">Repaso rápido</option>
              <option value="examen">Examen exigente</option>
              <option value="practico">Casos prácticos</option>
              <option value="trampa">Preguntas trampa</option>
            </select>
          </div>

          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginTop: '0.25rem' }}>
            Notas y recursos guardados ({activities.length})
          </div>
          {activities.length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Tus flashcards y guías generadas aparecerán aquí.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '240px', overflowY: 'auto' }}>
              {activities.map((act) => {
                const cards = act.type === 'flashcards' ? parseFlashcards(act.content) : [];
                return (
                  <div
                    key={act.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '0.35rem',
                      padding: '0.45rem 0.6rem', borderRadius: '10px',
                      border: '1px solid var(--border-subtle)', background: 'var(--bg-page)'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveStudio(
                        cards.length > 0
                          ? { type: 'flashcards', title: act.title, cards }
                          : { type: 'resumen', title: act.title, content: act.content }
                      )}
                      style={{
                        flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'transparent',
                        color: 'var(--text-title)', cursor: 'pointer', padding: 0,
                        display: 'flex', flexDirection: 'column', gap: '0.1rem'
                      }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cards.length > 0 ? '🃏' : '📄'} {act.title}
                      </span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {cards.length > 0 ? `${cards.length} tarjetas` : (act.createdAt?.replace('T', ' ') || '')}
                      </span>
                    </button>
                    <a
                      href={`/api/generated-activities/${act.id}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      title="Exportar a PDF"
                      style={{
                        padding: '0.28rem 0.5rem', borderRadius: '7px',
                        border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                        color: 'var(--text-title)', fontSize: '0.72rem', fontWeight: 700, textDecoration: 'none',
                        flexShrink: 0
                      }}
                    >
                      📄 PDF
                    </a>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Landing de Cuestionarios personalizables, enriquecimiento y PDF */}
      <section style={{
        background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
        borderRadius: '16px', padding: '1.25rem 1.35rem',
        display: 'flex', flexDirection: 'column', gap: '0.9rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.12rem', color: 'var(--text-title)' }}>
              🧠 Cuestionarios de la Asignatura ({quizzes.length})
            </h2>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              Practica aquí mismo, enriquécelos con las fuentes marcadas arriba o expórtalos a PDF (modo examen o con soluciones).
            </div>
          </div>
        </div>

        {quizzes.length === 0 ? (
          <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
            Aún no hay cuestionarios. Usa <strong>🧠 Cuestionario</strong> en el Studio de arriba para crear uno personalizado.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {quizzes.map((q) => {
              const isOpen = activeQuizId === q.id;
              const questions = q.questions || [];
              const missedCount = questions.filter((item, idx) => {
                const chosen = quizAnswers[`${q.id}-${idx}`];
                return chosen !== undefined && chosen !== item.correctIndex;
              }).length;

              return (
                <div
                  key={q.id}
                  style={{
                    border: '1px solid var(--border-subtle)', borderRadius: '14px',
                    background: 'var(--bg-page)', padding: '0.95rem 1.1rem',
                    display: 'flex', flexDirection: 'column', gap: '0.75rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-title)' }}>
                        {q.title}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                        {questions.length} preguntas · {q.createdAt?.replace('T', ' ') || ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() => setActiveQuizId(isOpen ? null : q.id)}
                        style={{
                          padding: '0.4rem 0.78rem', borderRadius: '9px', border: 'none',
                          background: isOpen ? '#1e293b' : accent, color: '#fff',
                          fontWeight: 700, fontSize: '0.79rem', cursor: 'pointer'
                        }}
                      >
                        {isOpen ? '🔽 Cerrar' : '▶ Practicar'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(enrichBusyId)}
                        onClick={() => handleEnrichQuiz(q.id, 'add')}
                        style={{
                          padding: '0.4rem 0.75rem', borderRadius: '9px',
                          border: '1px solid rgba(124, 58, 237, 0.35)', background: 'rgba(124, 58, 237, 0.08)',
                          color: '#6d28d9', fontWeight: 700, fontSize: '0.79rem', cursor: 'pointer'
                        }}
                      >
                        {enrichBusyId === `${q.id}-add` ? '⏳ Añadiendo...' : '✨ +5 preguntas'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(enrichBusyId)}
                        onClick={() => handleEnrichQuiz(q.id, 'explain')}
                        style={{
                          padding: '0.4rem 0.75rem', borderRadius: '9px',
                          border: '1px solid rgba(5, 150, 105, 0.35)', background: 'rgba(5, 150, 105, 0.08)',
                          color: '#047857', fontWeight: 700, fontSize: '0.79rem', cursor: 'pointer'
                        }}
                      >
                        {enrichBusyId === `${q.id}-explain` ? '⏳ Enriqueciendo...' : '💡 Enriquecer'}
                      </button>
                      <a
                        href={`/api/quizzes/${q.id}/pdf?solutions=false`}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          padding: '0.4rem 0.7rem', borderRadius: '9px',
                          border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                          color: 'var(--text-title)', fontWeight: 700, fontSize: '0.78rem', textDecoration: 'none'
                        }}
                      >
                        📄 PDF Examen
                      </a>
                      <a
                        href={`/api/quizzes/${q.id}/pdf?solutions=true`}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          padding: '0.4rem 0.7rem', borderRadius: '9px',
                          border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                          color: 'var(--text-title)', fontWeight: 700, fontSize: '0.78rem', textDecoration: 'none'
                        }}
                      >
                        ✅ PDF Soluciones
                      </a>
                    </div>
                  </div>

                  {isOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem' }}>
                      {questions.map((item, idx) => {
                        const key = `${q.id}-${idx}`;
                        const chosen = quizAnswers[key];
                        const answered = chosen !== undefined;
                        return (
                          <div key={idx} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '0.85rem 1rem' }}>
                            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-title)', marginBottom: '0.5rem' }}>
                              {idx + 1}. {item.question}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                              {(item.options || []).map((opt, optIdx) => {
                                const isChosen = chosen === optIdx;
                                const isCorrect = optIdx === item.correctIndex;
                                let bg = 'var(--bg-page)';
                                let border = '1px solid var(--border-subtle)';
                                if (answered) {
                                  if (isCorrect) {
                                    bg = 'rgba(22, 163, 74, 0.12)';
                                    border = '1px solid #16a34a';
                                  } else if (isChosen) {
                                    bg = 'rgba(239, 68, 68, 0.12)';
                                    border = '1px solid #dc2626';
                                  }
                                }
                                return (
                                  <button
                                    key={optIdx}
                                    type="button"
                                    onClick={() => setQuizAnswers((prev) => ({ ...prev, [key]: optIdx }))}
                                    style={{
                                      textAlign: 'left', padding: '0.48rem 0.75rem', borderRadius: '9px',
                                      border, background: bg, color: 'var(--text-title)',
                                      fontSize: '0.85rem', cursor: 'pointer', fontWeight: isChosen ? 700 : 500
                                    }}
                                  >
                                    {String.fromCharCode(97 + optIdx)}) {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {answered && item.explanation && (
                              <div style={{ marginTop: '0.5rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                                💡 {item.explanation}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {missedCount > 0 && (
                        <div style={{
                          padding: '0.75rem 1rem', borderRadius: '12px',
                          background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem'
                        }}>
                          <span style={{ fontSize: '0.86rem', fontWeight: 700, color: '#b45309' }}>
                            ⚠️ Tienes {missedCount} pregunta{missedCount > 1 ? 's' : ''} fallada{missedCount > 1 ? 's' : ''}.
                          </span>
                          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              disabled={missedReviewBusy}
                              onClick={() => handleReviewMissed(q, 'quiz')}
                              style={{
                                padding: '0.4rem 0.78rem', borderRadius: '8px', border: 'none',
                                background: '#d97706', color: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer'
                              }}
                            >
                              {missedReviewBusy ? '⏳ Creando...' : '🎯 Mini-Quiz de fallos'}
                            </button>
                            <button
                              type="button"
                              disabled={missedReviewBusy}
                              onClick={() => handleReviewMissed(q, 'flashcards')}
                              style={{
                                padding: '0.4rem 0.78rem', borderRadius: '8px', border: 'none',
                                background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer'
                              }}
                            >
                              {missedReviewBusy ? '⏳ Creando...' : '🃏 Flashcards de fallos'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--text-title)' }}>
                {activeStudio.type === 'flashcards' ? '🃏' : '📝'} {activeStudio.title}
              </h3>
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
            {activeStudio.type === 'flashcards' ? (
              <FlashcardDeck cards={activeStudio.cards || []} title={activeStudio.title} />
            ) : (
              <div style={{ fontSize: '0.94rem', lineHeight: 1.68, color: 'var(--text-main)' }}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{activeStudio.content || ''}</ReactMarkdown>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
