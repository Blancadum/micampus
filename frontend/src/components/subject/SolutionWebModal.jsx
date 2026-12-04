import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Modal que convierte una solución PDF subida en versión web Markdown
 * y permite convertirla en cuestionario o trabajarla con la IA.
 */
export default function SolutionWebModal({
  open,
  onClose,
  subjectId,
  taskTitle,
  upload,
  onQuizCreated,
}) {
  const [loading, setLoading] = useState(false);
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState('');
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizResult, setQuizResult] = useState(null);
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');

  const loadWebSolution = async (refresh = false) => {
    if (!upload) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/uploads/${subjectId}/${upload.id}/web-solution${refresh ? '?refresh=true' : ''}`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudo generar la solución web.');
      } else {
        setMarkdown(data.markdown || '');
      }
    } catch (e) {
      setError(`Error de conexión: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && upload) {
      setMarkdown('');
      setError('');
      setQuizResult(null);
      setAiAnswer('');
      loadWebSolution(false);
    }
  }, [open, upload?.id]);

  if (!open || !upload) return null;

  const handleToQuiz = async () => {
    setQuizBusy(true);
    setError('');
    setQuizResult(null);
    try {
      const res = await fetch(`/api/uploads/${subjectId}/${upload.id}/to-quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `Quiz · ${taskTitle}`, count: 6 }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudo crear el cuestionario.');
      } else {
        setQuizResult(data);
        if (onQuizCreated) await onQuizCreated(data);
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
    try {
      const res = await fetch(`/api/uploads/${subjectId}/${upload.id}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudo consultar la IA.');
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
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 1300,
        background: 'rgba(15, 23, 42, 0.62)', backdropFilter: 'blur(3px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(900px, 100%)', maxHeight: '90vh', overflow: 'hidden',
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '18px', padding: '1.35rem 1.5rem',
          boxShadow: '0 24px 60px rgba(0,0,0,0.28)',
          display: 'flex', flexDirection: 'column', gap: '0.85rem'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-title)' }}>
              ✨ Solución Web · {taskTitle}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              Fuente: <code>{upload.originalName}</code>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              disabled={loading || quizBusy || !markdown}
              onClick={handleToQuiz}
              style={{
                padding: '0.42rem 0.78rem', borderRadius: '9px', border: 'none',
                background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.82rem',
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
                padding: '0.42rem 0.7rem', borderRadius: '9px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer'
              }}
            >
              🔄 Regenerar
            </button>
            <a
              href={`/api/uploads/${subjectId}/${upload.storedName}`}
              download={upload.originalName}
              style={{
                padding: '0.42rem 0.7rem', borderRadius: '9px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.8rem', textDecoration: 'none'
              }}
            >
              📥 PDF original
            </a>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '0.38rem 0.65rem', borderRadius: '9px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                color: 'var(--text-title)', fontWeight: 700, cursor: 'pointer'
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {error && (
          <div style={{ padding: '0.75rem 0.9rem', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c', fontSize: '0.86rem' }}>
            ⚠️ {error}
          </div>
        )}

        {quizResult && (
          <div style={{ padding: '0.75rem 0.95rem', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', color: '#065f46', fontSize: '0.88rem', fontWeight: 600 }}>
            ✅ Cuestionario <strong>{quizResult.title}</strong> ({quizResult.questions?.length || 0} preguntas) guardado en la pestaña <strong>Quiz</strong> de esta asignatura.
          </div>
        )}

        <div
          className="solution-web-md"
          style={{
            background: 'var(--bg-page)', border: '1px solid var(--border-subtle)',
            borderRadius: '12px', padding: '1.25rem 1.5rem',
            flex: 1, minHeight: '180px', overflowY: 'auto',
            fontSize: '0.94rem', lineHeight: 1.68, color: 'var(--text-main)'
          }}
        >
          <style>{`
            .solution-web-md h2, .solution-web-md h3 {
              margin: 1.25rem 0 0.5rem 0;
              color: var(--text-title);
              line-height: 1.35;
            }
            .solution-web-md h2:first-child, .solution-web-md h3:first-child {
              margin-top: 0;
            }
            .solution-web-md p {
              margin: 0.45rem 0 0.7rem 0;
            }
            .solution-web-md ul, .solution-web-md ol {
              margin: 0.45rem 0 0.85rem 0;
              padding-left: 1.35rem;
              display: flex;
              flex-direction: column;
              gap: 0.32rem;
            }
            .solution-web-md hr {
              border: none;
              border-top: 1px solid var(--border-subtle);
              margin: 1.15rem 0;
            }
            .solution-web-md blockquote {
              margin: 0.65rem 0 0.25rem 0;
              padding: 0.6rem 0.9rem;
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
            <div style={{ color: 'var(--text-muted)', padding: '1.5rem 0', textAlign: 'center' }}>
              ⏳ Leyendo el PDF y convirtiendo la solución a formato web con IA...
            </div>
          ) : markdown ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
          ) : (
            <div style={{ color: 'var(--text-muted)' }}>Sin contenido generado todavía.</div>
          )}
        </div>

        {markdown && (
          <div style={{ flexShrink: 0, borderTop: '1px solid var(--border-subtle)', paddingTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.6rem', maxHeight: '34vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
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
                    padding: '0.32rem 0.65rem', borderRadius: '999px',
                    border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                    color: 'var(--text-title)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer'
                  }}
                >
                  ✨ {preset}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => { e.preventDefault(); handleAsk(); }}
              style={{ display: 'flex', gap: '0.5rem' }}
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Pídele algo a la IA sobre esta solución (ej. convierte esto en flashcards)..."
                style={{
                  flex: 1, padding: '0.55rem 0.75rem', borderRadius: '9px',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                  color: 'var(--text-title)', fontSize: '0.85rem'
                }}
              />
              <button
                type="submit"
                disabled={aiBusy || !question.trim()}
                style={{
                  padding: '0.55rem 0.95rem', borderRadius: '9px', border: 'none',
                  background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: '0.84rem',
                  cursor: aiBusy ? 'wait' : 'pointer'
                }}
              >
                {aiBusy ? '⏳...' : 'Enviar'}
              </button>
            </form>
            {aiAnswer && (
              <div style={{
                padding: '0.85rem 1rem', borderRadius: '10px',
                background: 'rgba(59, 130, 246, 0.06)', border: '1px solid rgba(59, 130, 246, 0.25)',
                fontSize: '0.88rem', lineHeight: 1.55
              }}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiAnswer}</ReactMarkdown>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
