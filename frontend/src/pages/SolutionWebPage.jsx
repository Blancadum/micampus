import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Página dedicada para visualizar la solución PDF convertida a web,
 * convertirla en cuestionario interactivo y trabajar sobre ella con la IA.
 */
export default function SolutionWebPage() {
  const { subjectId, uploadId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const taskTitle = searchParams.get('title') || 'Solución';

  const [loading, setLoading] = useState(false);
  const [fileTitle, setFileTitle] = useState('');
  const [storedName, setStoredName] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState('');
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizResult, setQuizResult] = useState(null);
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [showAiAnswer, setShowAiAnswer] = useState(false);
  const aiResultRef = useRef(null);

  const parseJsonSafe = async (res) => {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
    }
  };

  const loadWebSolution = async (refresh = false) => {
    if (!subjectId || !uploadId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/uploads/${subjectId}/${uploadId}/web-solution${refresh ? '?refresh=true' : ''}`,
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
    loadWebSolution(false);
    fetch('/api/campus')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const found = data?.uploads?.find((u) => u.id === uploadId);
        if (found) {
          setStoredName(found.storedName || '');
          if (!fileTitle) setFileTitle(found.originalName || '');
        }
      })
      .catch(() => {});
  }, [subjectId, uploadId]);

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
    if (!q) return;
    setAiBusy(true);
    setError('');
    setShowAiAnswer(false);
    setAiAnswer('');
    try {
      const res = await fetch(`/api/uploads/${subjectId}/${uploadId}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || `No se pudo consultar la IA (HTTP ${res.status}).`);
      } else {
        setAiAnswer(data.answer || '');
        if (!promptText) setQuestion('');
      }
    } catch (e) {
      setError(`Error al consultar IA: ${e.message}`);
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
              href={`/api/uploads/${subjectId}/${storedName}`}
              download={fileTitle || storedName}
              style={{
                padding: '0.5rem 0.85rem', borderRadius: '10px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.84rem', textDecoration: 'none'
              }}
            >
              📥 PDF original
            </a>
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

      {markdown && (
        <section style={{
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '16px', padding: '1.25rem 1.5rem',
          display: 'flex', flexDirection: 'column', gap: '0.75rem'
        }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-title)' }}>
            🤖 Trabajar esta solución con IA
          </h2>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {[
              'Resúmeme los conceptos clave y errores típicos de esta solución.',
              'Explícame paso a paso las respuestas más difíciles.',
              'Crea 5 preguntas trampa de repaso basadas en esto.',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={aiBusy}
                onClick={() => handleAsk(preset)}
                style={{
                  padding: '0.35rem 0.75rem', borderRadius: '999px',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                  color: 'var(--text-title)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer'
                }}
              >
                ✨ {preset}
              </button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); handleAsk(); }} style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Pídele algo a la IA sobre esta solución (ej. convierte esto en flashcards)..."
              style={{
                flex: 1, padding: '0.6rem 0.85rem', borderRadius: '10px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-page)',
                color: 'var(--text-title)', fontSize: '0.88rem'
              }}
            />
            <button
              type="submit"
              disabled={aiBusy || !question.trim()}
              style={{
                padding: '0.6rem 1.1rem', borderRadius: '10px', border: 'none',
                background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: '0.86rem',
                cursor: aiBusy ? 'wait' : 'pointer'
              }}
            >
              {aiBusy ? '⏳...' : 'Enviar'}
            </button>
          </form>
          {aiBusy && (
            <div style={{
              padding: '0.75rem 1rem', borderRadius: '10px',
              background: 'rgba(37, 99, 235, 0.08)', border: '1px solid rgba(37, 99, 235, 0.25)',
              color: '#1d4ed8', fontSize: '0.88rem', fontWeight: 600
            }}>
              ⏳ Ok, procesando petición...
            </div>
          )}
          {!aiBusy && aiAnswer && (
            <div style={{
              padding: '0.75rem 1rem', borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)',
              color: '#065f46', fontSize: '0.88rem', fontWeight: 600,
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem'
            }}>
              <span>✅ ¡Listo! Respuesta generada.</span>
              <button
                type="button"
                onClick={() => {
                  const next = !showAiAnswer;
                  setShowAiAnswer(next);
                  if (next) {
                    setTimeout(() => aiResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
                  }
                }}
                style={{
                  padding: '0.4rem 0.85rem', borderRadius: '8px', border: 'none',
                  background: '#059669', color: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
                }}
              >
                {showAiAnswer ? '🔽 Ocultar resultado' : '👁️ Ver lo que ha generado'}
              </button>
            </div>
          )}
          {showAiAnswer && aiAnswer && (
            <div
              ref={aiResultRef}
              style={{
                padding: '1rem 1.15rem', borderRadius: '12px',
                background: 'rgba(59, 130, 246, 0.06)', border: '1px solid rgba(59, 130, 246, 0.25)',
                fontSize: '0.92rem', lineHeight: 1.6
              }}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiAnswer}</ReactMarkdown>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
