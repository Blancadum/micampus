import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import FlashcardDeck, { parseFlashcards } from './FlashcardDeck.jsx';
import StudyGuideViewer from './StudyGuideViewer.jsx';

const TYPE_META = {
  resumen: { label: '📝 Resumen', color: '#0284c7', bg: 'rgba(2, 132, 199, 0.12)' },
  flashcards: { label: '🃏 Flashcards', color: '#9333ea', bg: 'rgba(147, 51, 234, 0.12)' },
  cuestionario: { label: '❓ Cuestionario IA', color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.12)' },
  apuntes: { label: '📚 Apuntes / Esquema', color: '#059669', bg: 'rgba(5, 150, 105, 0.12)' },
  ia: { label: '✨ Actividad IA', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.12)' },
};

/**
 * Panel que reúne todas las actividades generadas para la asignatura:
 * cuestionarios interactivos y resúmenes/flashcards/respuestas generadas con IA.
 */
export default function GeneratedActivitiesPanel({
  subject,
  quizzes = [],
  generatedActivities = [],
  accent = '#22c55e',
  onOpenQuizzesTab,
  onReload,
}) {
  const [expandedId, setExpandedId] = useState(
    generatedActivities.length > 0 ? generatedActivities[0].id : null
  );
  const [busyId, setBusyId] = useState('');

  const subjectQuizzes = quizzes.filter((q) => q.subjectId === subject.id);
  const subjectActivities = generatedActivities.filter((a) => a.subjectId === subject.id);

  const handleDeleteActivity = async (id) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/generated-activities/${id}`, { method: 'DELETE' });
      if (res.ok && onReload) await onReload();
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteQuiz = async (id) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/quizzes/${id}`, { method: 'DELETE' });
      if (res.ok && onReload) await onReload();
    } finally {
      setBusyId('');
    }
  };

  const total = subjectQuizzes.length + subjectActivities.length;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--text-title)' }}>
          ✨ Actividades Generadas ({total})
        </h2>
      </div>

      {total === 0 ? (
        <div style={{
          background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
          borderRadius: '16px', padding: '1.5rem', color: 'var(--text-muted)', lineHeight: 1.6
        }}>
          Todavía no hay actividades generadas en esta asignatura.
          Cuando pulses <strong>🧠 Convertir en Cuestionario</strong> o pidas resúmenes, flashcards o preguntas en el <strong>💬 Chat con la IA</strong> dentro de <strong>✨ Ver solución web</strong>, aparecerán guardadas aquí automáticamente.
        </div>
      ) : (
        <>
          {subjectQuizzes.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--text-title)' }}>
                🧠 Cuestionarios interactivos ({subjectQuizzes.length})
              </h3>
              {subjectQuizzes.map((q) => (
                <div
                  key={q.id}
                  style={{
                    background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
                    borderRadius: '14px', padding: '0.95rem 1.15rem',
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    flexWrap: 'wrap', gap: '0.75rem'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-title)' }}>
                      {q.title}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      {(q.questions || []).length} preguntas · {q.createdAt || ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={onOpenQuizzesTab}
                      style={{
                        padding: '0.42rem 0.85rem', borderRadius: '9px', border: 'none',
                        background: accent, color: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
                      }}
                    >
                      ▶ Practicar en Quiz
                    </button>
                    <button
                      type="button"
                      disabled={busyId === q.id}
                      onClick={() => handleDeleteQuiz(q.id)}
                      title="Eliminar cuestionario"
                      style={{
                        padding: '0.42rem 0.65rem', borderRadius: '9px',
                        border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                        color: 'var(--text-muted)', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
                      }}
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subjectActivities.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--text-title)' }}>
                📄 Resúmenes, flashcards y material IA ({subjectActivities.length})
              </h3>
              {subjectActivities.map((act) => {
                const meta = TYPE_META[act.type] || TYPE_META.ia;
                const isOpen = expandedId === act.id;
                return (
                  <div
                    key={act.id}
                    style={{
                      background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
                      borderRadius: '14px', padding: '1rem 1.2rem',
                      display: 'flex', flexDirection: 'column', gap: '0.75rem'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ flex: 1, minWidth: '220px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
                          <span style={{
                            padding: '0.18rem 0.6rem', borderRadius: '999px',
                            background: meta.bg, color: meta.color,
                            fontSize: '0.75rem', fontWeight: 700
                          }}>
                            {meta.label}
                          </span>
                          {act.createdAt && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {act.createdAt.replace('T', ' ')}
                            </span>
                          )}
                        </div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-title)' }}>
                          {act.title}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : act.id)}
                          style={{
                            padding: '0.42rem 0.85rem', borderRadius: '9px',
                            border: '1px solid var(--border-subtle)',
                            background: isOpen ? accent : 'var(--bg-subtle)',
                            color: isOpen ? '#fff' : 'var(--text-title)',
                            fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
                          }}
                        >
                          {isOpen ? '🔽 Ocultar' : '👁️ Ver contenido'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === act.id}
                          onClick={() => handleDeleteActivity(act.id)}
                          title="Eliminar actividad generada"
                          style={{
                            padding: '0.42rem 0.65rem', borderRadius: '9px',
                            border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                            color: 'var(--text-muted)', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
                          }}
                        >
                          🗑️
                        </button>
                      </div>
                    </div>

                    {isOpen && (() => {
                      const cards = act.type === 'flashcards' ? parseFlashcards(act.content) : [];
                      return (
                        <div style={{
                          padding: '0.95rem 1.1rem', borderRadius: '12px',
                          background: 'var(--bg-page)', border: '1px solid var(--border-subtle)',
                          fontSize: '0.92rem', lineHeight: 1.65
                        }}>
                          {cards.length > 0 ? (
                            <FlashcardDeck cards={cards} title={act.title} />
                          ) : (
                            <StudyGuideViewer content={act.content || ''} pdfUrl={`/api/generated-activities/${act.id}/pdf`} />
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
