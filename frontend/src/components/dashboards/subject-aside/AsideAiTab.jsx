import React, { useEffect, useMemo, useState } from 'react';

/**
 * Pestaña lateral de IA para generar PDFs del temario y cuestionarios
 * completos o personalizados directamente desde el visor de lecciones.
 */
export default function AsideAiTab({
  subjectConfig,
  topics = [],
  currentTopic = null,
  themeColor = '#3b82f6',
}) {
  const [loadedTopics, setLoadedTopics] = useState(topics);
  const [loadingTopics, setLoadingTopics] = useState(false);

  const [pdfUnit, setPdfUnit] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);

  const [quizScope, setQuizScope] = useState('all'); // 'all' | 'current' | unitTitle
  const [quizCount, setQuizCount] = useState(8);
  const [quizMode, setQuizMode] = useState('repaso');
  const [customPrompt, setCustomPrompt] = useState('');
  const [quizBusy, setQuizBusy] = useState(false);
  const [generatedQuiz, setGeneratedQuiz] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    if (Array.isArray(topics) && topics.length > 0) {
      setLoadedTopics(topics);
      return;
    }
    if (!subjectConfig?.lecciones) return;
    let active = true;
    setLoadingTopics(true);
    fetch(subjectConfig.lecciones)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (active && Array.isArray(data)) setLoadedTopics(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingTopics(false);
      });
    return () => { active = false; };
  }, [topics, subjectConfig?.lecciones]);

  const units = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const t of loadedTopics) {
      const u = (t.moduleTitle || t.unit || '').trim();
      if (u && !seen.has(u)) {
        seen.add(u);
        list.push(u);
      }
    }
    return list;
  }, [loadedTopics]);

  const parseJsonSafe = async (res) => {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
    }
  };

  const toBackendLessons = (list) =>
    list.map((t, idx) => ({
      id: t.id || t.slug || `t-${idx}`,
      unit: t.moduleTitle || t.unit || 'General',
      title: t.topicNum && !t.isOverview ? `${String(t.topicNum).replace(/\.$/, '')}. ${t.title}` : (t.title || `Tema ${idx + 1}`),
      content: t.contentMd || t.content || t.summary || '',
    }));

  const handleGeneratePdf = async () => {
    if (pdfBusy || loadedTopics.length === 0) return;
    setPdfBusy(true);
    setError('');
    try {
      const targetTopics = pdfUnit
        ? loadedTopics.filter((t) => (t.moduleTitle || t.unit || '').trim() === pdfUnit)
        : loadedTopics;
      const subjectKey = subjectConfig?.code || subjectConfig?.id || 'ioc';
      const res = await fetch(`/api/subjects/${encodeURIComponent(subjectKey)}/export-custom-pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'book',
          title: subjectConfig?.title || 'Temario',
          color: subjectConfig?.color || themeColor,
          unit: pdfUnit || '',
          lessons: toBackendLessons(targetTopics),
        }),
      });
      if (!res.ok) {
        const errData = await parseJsonSafe(res);
        setError(errData.error || `No se pudo generar el PDF (HTTP ${res.status}).`);
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch (e) {
      setError(`Error generando PDF: ${e.message}`);
    } finally {
      setPdfBusy(false);
    }
  };

  const buildScopedContent = () => {
    let pool = loadedTopics;
    if (quizScope === 'current' && currentTopic) {
      pool = [currentTopic];
    } else if (quizScope !== 'all') {
      pool = loadedTopics.filter((t) => (t.moduleTitle || t.unit || '').trim() === quizScope);
    }
    if (pool.length === 0) pool = loadedTopics;

    const MAX_TOTAL = 15000;
    const perTopic = Math.max(600, Math.floor(MAX_TOTAL / Math.max(1, pool.length)));
    const chunks = [];
    for (const t of pool) {
      const md = (t.contentMd || t.content || t.summary || '').trim();
      if (!md) continue;
      const header = `## ${t.topicNum ? `${t.topicNum}. ` : ''}${t.title || ''}\n`;
      chunks.push(header + (md.length > perTopic ? md.slice(0, perTopic) : md));
    }
    let combined = chunks.join('\n\n').slice(0, MAX_TOTAL);
    if (customPrompt.trim()) {
      combined = `INSTRUCCIÓN DE PERSONALIZACIÓN DEL ESTUDIANTE:\n${customPrompt.trim()}\n\nCONTENIDO DEL TEMARIO:\n${combined}`;
    }
    return combined;
  };

  const handleGenerateQuiz = async () => {
    if (quizBusy || loadedTopics.length === 0) return;
    setQuizBusy(true);
    setError('');
    setGeneratedQuiz(null);
    setQuizAnswers({});
    try {
      const contentText = buildScopedContent();
      const scopeLabel = quizScope === 'all'
        ? 'Todo el temario'
        : quizScope === 'current'
        ? (currentTopic?.title || 'Tema actual')
        : quizScope;
      const subjectKey = subjectConfig?.code || subjectConfig?.id || 'ioc';
      const res = await fetch('/api/quizzes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectId: subjectKey,
          unit: scopeLabel,
          title: `Quiz ${subjectConfig?.shortTitle || subjectConfig?.title || ''} · ${scopeLabel}`.slice(0, 80),
          count: quizCount,
          mode: quizMode,
          contentText,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || `No se pudo generar el cuestionario (HTTP ${res.status}).`);
      } else {
        setGeneratedQuiz(data);
      }
    } catch (e) {
      setError(`Error generando cuestionario: ${e.message}`);
    } finally {
      setQuizBusy(false);
    }
  };

  if (loadingTopics) {
    return (
      <div style={{ padding: '1.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
        ⏳ Cargando contenido de la asignatura...
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.86rem' }}>
      {error && (
        <div style={{
          padding: '0.65rem 0.8rem', borderRadius: '10px',
          background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c', fontSize: '0.82rem'
        }}>
          ⚠️ {error}
        </div>
      )}

      {/* Bloque 1: Generar PDF del temario */}
      <div style={{
        padding: '0.85rem', borderRadius: '12px',
        border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
        display: 'flex', flexDirection: 'column', gap: '0.6rem'
      }}>
        <div style={{ fontWeight: 700, color: 'var(--text-title)', fontSize: '0.9rem' }}>
          📄 Generar PDF del Temario
        </div>
        <select
          value={pdfUnit}
          onChange={(e) => setPdfUnit(e.target.value)}
          style={{
            padding: '0.45rem 0.6rem', borderRadius: '8px',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
            color: 'var(--text-title)', fontSize: '0.82rem'
          }}
        >
          <option value="">Todo el temario ({loadedTopics.length} apartados)</option>
          {units.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={pdfBusy || loadedTopics.length === 0}
          onClick={handleGeneratePdf}
          style={{
            padding: '0.52rem 0.85rem', borderRadius: '9px', border: 'none',
            background: themeColor, color: '#fff', fontWeight: 700, fontSize: '0.84rem',
            cursor: pdfBusy ? 'wait' : 'pointer'
          }}
        >
          {pdfBusy ? '⏳ Generando PDF...' : '📄 Abrir / Descargar PDF'}
        </button>
      </div>

      {/* Bloque 2: Generar Cuestionario personalizado */}
      <div style={{
        padding: '0.85rem', borderRadius: '12px',
        border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
        display: 'flex', flexDirection: 'column', gap: '0.6rem'
      }}>
        <div style={{ fontWeight: 700, color: 'var(--text-title)', fontSize: '0.9rem' }}>
          🧠 Cuestionario con IA
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
          Contenido incluido
          <select
            value={quizScope}
            onChange={(e) => setQuizScope(e.target.value)}
            style={{
              padding: '0.42rem 0.6rem', borderRadius: '8px',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
              color: 'var(--text-title)', fontSize: '0.82rem'
            }}
          >
            <option value="all">Todo el contenido de la asignatura</option>
            {currentTopic && (
              <option value="current">Tema actual: {currentTopic.title}</option>
            )}
            {units.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
          <select
            value={quizCount}
            onChange={(e) => setQuizCount(Number(e.target.value))}
            style={{
              padding: '0.42rem 0.55rem', borderRadius: '8px',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
              color: 'var(--text-title)', fontSize: '0.8rem', fontWeight: 600
            }}
          >
            <option value={5}>5 preguntas</option>
            <option value={8}>8 preguntas</option>
            <option value={12}>12 preguntas</option>
            <option value={15}>15 preguntas</option>
          </select>
          <select
            value={quizMode}
            onChange={(e) => setQuizMode(e.target.value)}
            style={{
              padding: '0.42rem 0.55rem', borderRadius: '8px',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
              color: 'var(--text-title)', fontSize: '0.8rem', fontWeight: 600
            }}
          >
            <option value="repaso">Repaso rápido</option>
            <option value="examen">Examen exigente</option>
            <option value="practico">Casos prácticos</option>
            <option value="trampa">Preguntas trampa</option>
          </select>
        </div>

        <textarea
          rows={2}
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          placeholder="Personalización opcional (ej. enfócate en Flexbox, CSS Grid y WCAG)..."
          style={{
            padding: '0.48rem 0.65rem', borderRadius: '8px',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
            color: 'var(--text-title)', fontSize: '0.8rem', resize: 'vertical', fontFamily: 'inherit'
          }}
        />

        <button
          type="button"
          disabled={quizBusy || loadedTopics.length === 0}
          onClick={handleGenerateQuiz}
          style={{
            padding: '0.52rem 0.85rem', borderRadius: '9px', border: 'none',
            background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.84rem',
            cursor: quizBusy ? 'wait' : 'pointer'
          }}
        >
          {quizBusy ? '⏳ Ok, procesando petición...' : '🧠 Generar Cuestionario'}
        </button>

        {quizBusy && (
          <div style={{
            padding: '0.5rem 0.7rem', borderRadius: '8px',
            background: 'rgba(124, 58, 237, 0.1)', color: '#5b21b6',
            fontSize: '0.8rem', fontWeight: 600
          }}>
            ⏳ Ok, procesando petición...
          </div>
        )}
      </div>

      {/* Resultado interactivo del cuestionario generado */}
      {generatedQuiz && (
        <div style={{
          padding: '0.85rem', borderRadius: '12px',
          border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
          display: 'flex', flexDirection: 'column', gap: '0.65rem'
        }}>
          <div style={{ fontWeight: 700, color: 'var(--text-title)', fontSize: '0.9rem' }}>
            ✅ {generatedQuiz.title}
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <a
              href={`/api/quizzes/${generatedQuiz.id}/pdf?solutions=false`}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: '0.32rem 0.65rem', borderRadius: '7px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.76rem', textDecoration: 'none'
              }}
            >
              📄 PDF Examen
            </a>
            <a
              href={`/api/quizzes/${generatedQuiz.id}/pdf?solutions=true`}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: '0.32rem 0.65rem', borderRadius: '7px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                color: 'var(--text-title)', fontWeight: 700, fontSize: '0.76rem', textDecoration: 'none'
              }}
            >
              ✅ PDF Soluciones
            </a>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {(generatedQuiz.questions || []).map((item, idx) => {
              const chosen = quizAnswers[idx];
              const answered = chosen !== undefined;
              return (
                <div key={idx} style={{
                  padding: '0.65rem', borderRadius: '10px',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                  display: 'flex', flexDirection: 'column', gap: '0.35rem'
                }}>
                  <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-title)' }}>
                    {idx + 1}. {item.question}
                  </div>
                  {(item.options || []).map((opt, optIdx) => {
                    const isChosen = chosen === optIdx;
                    const isCorrect = optIdx === item.correctIndex;
                    let bg = 'var(--bg-card)';
                    let border = '1px solid var(--border-subtle)';
                    if (answered) {
                      if (isCorrect) {
                        bg = 'rgba(22, 163, 74, 0.14)';
                        border = '1px solid #16a34a';
                      } else if (isChosen) {
                        bg = 'rgba(239, 68, 68, 0.14)';
                        border = '1px solid #dc2626';
                      }
                    }
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => setQuizAnswers((prev) => ({ ...prev, [idx]: optIdx }))}
                        style={{
                          textAlign: 'left', padding: '0.36rem 0.55rem', borderRadius: '7px',
                          border, background: bg, color: 'var(--text-title)',
                          fontSize: '0.78rem', cursor: 'pointer', fontWeight: isChosen ? 700 : 500
                        }}
                      >
                        {String.fromCharCode(97 + optIdx)}) {opt}
                      </button>
                    );
                  })}
                  {answered && item.explanation && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                      💡 {item.explanation}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
