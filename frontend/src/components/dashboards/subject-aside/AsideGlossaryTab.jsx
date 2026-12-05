import React, { useEffect, useMemo, useState } from 'react';

/**
 * Extrae términos y definiciones estructuradas (**Término:** Definición o **Término** — Definición)
 * desde una lista de temas de LessonViewer.
 */
function extractGlossaryTerms(topics = []) {
  const seen = new Map();
  const patterns = [
    /(?:^|\n)\s*(?:[-*]\s+)?\*\*([^\*\n]{2,65}?):\*\*\s+([^\n]{8,280})/g,
    /(?:^|\n)\s*(?:[-*]\s+)?\*\*([^\*\n]{2,65}?)\*\*\s*(?::|—|–|-)\s+([^\n]{8,280})/g,
  ];

  for (const t of topics) {
    const md = t.contentMd || t.content || '';
    if (!md) continue;
    const unitLabel = t.moduleShort || t.moduleTitle || t.unit || 'General';

    for (const pat of patterns) {
      pat.lastIndex = 0;
      let m;
      while ((m = pat.exec(md)) !== null) {
        const term = m[1].replace(/[`*_]/g, '').trim();
        const def = m[2].replace(/[`*_]/g, '').trim();
        const lower = term.toLowerCase();
        if (!term || !def || lower.startsWith('nota') || lower.startsWith('analog') || lower.startsWith('ejemplo')) {
          continue;
        }
        const key = lower;
        if (!seen.has(key)) {
          seen.set(key, {
            term,
            definition: def,
            unit: unitLabel,
            unitFull: t.moduleTitle || t.unit || unitLabel,
            topicTitle: t.title || '',
            topicSlug: t.slug || '',
          });
        }
      }
    }
  }

  return Array.from(seen.values()).sort((a, b) => a.term.localeCompare(b.term, 'es'));
}

/**
 * Pestaña lateral de Glosario de la asignatura con buscador, filtro por unidad
 * y exportación directa a PDF.
 */
export default function AsideGlossaryTab({
  subjectConfig,
  topics = [],
  themeColor = '#3b82f6',
  onSelectLesson = null,
}) {
  const [loadedTopics, setLoadedTopics] = useState(topics);
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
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

  const terms = useMemo(() => extractGlossaryTerms(loadedTopics), [loadedTopics]);

  const units = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const item of terms) {
      if (item.unit && !seen.has(item.unit)) {
        seen.add(item.unit);
        list.push(item.unit);
      }
    }
    return list;
  }, [terms]);

  const filteredTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return terms.filter((item) => {
      if (unitFilter && item.unit !== unitFilter) return false;
      if (!q) return true;
      return item.term.toLowerCase().includes(q) || item.definition.toLowerCase().includes(q);
    });
  }, [terms, unitFilter, searchQuery]);

  const handleExportGlossaryPdf = async () => {
    if (pdfBusy || loadedTopics.length === 0) return;
    setPdfBusy(true);
    setError('');
    try {
      const subjectKey = subjectConfig?.code || subjectConfig?.id || 'ioc';
      const lessons = loadedTopics.map((t, idx) => ({
        id: t.id || t.slug || `g-${idx}`,
        unit: t.moduleShort || t.moduleTitle || t.unit || 'General',
        title: t.title || `Tema ${idx + 1}`,
        content: t.contentMd || t.content || '',
      }));
      const res = await fetch(`/api/subjects/${encodeURIComponent(subjectKey)}/export-custom-pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'glossary',
          title: subjectConfig?.title || 'Glosario',
          color: subjectConfig?.color || themeColor,
          unit: unitFilter || '',
          lessons,
        }),
      });
      if (!res.ok) {
        setError(`No se pudo generar el PDF del glosario (HTTP ${res.status}).`);
        return;
      }
      const blob = await res.blob();
      window.open(URL.createObjectURL(blob), '_blank', 'noopener,noreferrer');
    } catch (e) {
      setError(`Error generando PDF: ${e.message}`);
    } finally {
      setPdfBusy(false);
    }
  };

  if (loadingTopics) {
    return (
      <div style={{ padding: '1.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
        ⏳ Extrayendo términos del glosario...
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {error && (
        <div style={{ padding: '0.6rem 0.75rem', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c', fontSize: '0.8rem' }}>
          ⚠️ {error}
        </div>
      )}

      <div className="right-drawer-search-box">
        <span className="right-drawer-search-icon">🔍</span>
        <input
          type="text"
          className="right-drawer-search-input"
          placeholder="Buscar término o definición..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => setUnitFilter('')}
          style={{
            padding: '0.25rem 0.55rem', borderRadius: '999px',
            border: '1px solid var(--border-subtle)',
            background: unitFilter === '' ? themeColor : 'var(--bg-subtle)',
            color: unitFilter === '' ? '#fff' : 'var(--text-title)',
            fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer'
          }}
        >
          Todas ({terms.length})
        </button>
        {units.map((u) => (
          <button
            key={u}
            type="button"
            onClick={() => setUnitFilter(u)}
            style={{
              padding: '0.25rem 0.55rem', borderRadius: '999px',
              border: '1px solid var(--border-subtle)',
              background: unitFilter === u ? themeColor : 'var(--bg-subtle)',
              color: unitFilter === u ? '#fff' : 'var(--text-title)',
              fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer'
            }}
          >
            {u}
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={pdfBusy || terms.length === 0}
        onClick={handleExportGlossaryPdf}
        style={{
          padding: '0.45rem 0.75rem', borderRadius: '9px',
          border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
          color: 'var(--text-title)', fontWeight: 700, fontSize: '0.8rem',
          cursor: pdfBusy ? 'wait' : 'pointer'
        }}
      >
        {pdfBusy ? '⏳ Generando PDF...' : '📄 Abrir Glosario en PDF'}
      </button>

      {filteredTerms.length === 0 ? (
        <div style={{ padding: '1rem 0.5rem', color: 'var(--text-muted)', fontSize: '0.84rem', textAlign: 'center' }}>
          No se encontraron términos con ese filtro.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {filteredTerms.map((item, idx) => (
            <div
              key={`${item.term}-${idx}`}
              style={{
                padding: '0.65rem 0.75rem', borderRadius: '10px',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
                display: 'flex', flexDirection: 'column', gap: '0.25rem'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.4rem' }}>
                <strong style={{ color: 'var(--text-title)', fontSize: '0.84rem' }}>{item.term}</strong>
                {onSelectLesson && item.topicSlug ? (
                  <button
                    type="button"
                    onClick={() => onSelectLesson(item.topicSlug)}
                    title={`Ir al tema: ${item.topicTitle}`}
                    style={{
                      padding: '0.12rem 0.42rem', borderRadius: '6px',
                      border: `1px solid ${themeColor}45`, background: `${themeColor}15`,
                      color: themeColor, fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer', flexShrink: 0
                    }}
                  >
                    {item.unit}
                  </button>
                ) : (
                  <span style={{
                    padding: '0.12rem 0.42rem', borderRadius: '6px',
                    background: 'var(--bg-card)', color: 'var(--text-muted)',
                    fontSize: '0.68rem', fontWeight: 700, flexShrink: 0
                  }}>
                    {item.unit}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
                {item.definition}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
