import React, { useMemo, useState } from 'react';

/**
 * Parsea tarjetas desde JSON ([{front, back}]) o desde texto Markdown
 * con formato "Pregunta: ... / Respuesta: ...".
 */
export function parseFlashcards(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((c) => ({
        front: String(c?.front || c?.question || c?.pregunta || '').trim(),
        back: String(c?.back || c?.answer || c?.respuesta || '').trim(),
      }))
      .filter((c) => c.front && c.back);
  }
  const text = String(raw).trim();
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (Array.isArray(parsed)) {
        const cards = parsed
          .map((c) => ({
            front: String(c?.front || c?.question || c?.pregunta || '').trim(),
            back: String(c?.back || c?.answer || c?.respuesta || '').trim(),
          }))
          .filter((c) => c.front && c.back);
        if (cards.length > 0) return cards;
      }
    } catch {
      // Fallback to markdown regex below
    }
  }

  const cards = [];
  const regex = /\*\*Pregunta:\*\*\s*([\s\S]*?)(?:\n|\r\n)\s*[-*]?\s*\*\*Respuesta:\*\*\s*([\s\S]*?)(?=(?:\n\s*(?:---|###|\*\*Tarjeta|\*\*Pregunta:)|$))/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const front = match[1].trim();
    const back = match[2].trim();
    if (front && back) cards.push({ front, back });
  }
  return cards;
}

/**
 * Visor interactivo de Flashcards estilo NotebookLM:
 * tarjeta volteable, navegación anterior/siguiente, mezclar y contador de dominio.
 */
export default function FlashcardDeck({ cards = [], title = 'Flashcards de estudio' }) {
  const [deck, setDeck] = useState(cards);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState(() => new Set());

  useMemo(() => {
    setDeck(cards);
    setIndex(0);
    setFlipped(false);
    setKnown(new Set());
  }, [cards]);

  if (!deck || deck.length === 0) {
    return (
      <div style={{ padding: '1rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        No se encontraron tarjetas válidas.
      </div>
    );
  }

  const current = deck[Math.min(index, deck.length - 1)];
  const progress = Math.round(((index + 1) / deck.length) * 100);

  const goTo = (nextIdx) => {
    setFlipped(false);
    setIndex((nextIdx + deck.length) % deck.length);
  };

  const handleShuffle = () => {
    const copy = [...deck];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setDeck(copy);
    setIndex(0);
    setFlipped(false);
  };

  const toggleKnown = () => {
    setKnown((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-muted)' }}>
          🃏 {title} · Tarjeta {index + 1} de {deck.length} · ✅ {known.size} dominadas
        </div>
        <button
          type="button"
          onClick={handleShuffle}
          style={{
            padding: '0.32rem 0.7rem', borderRadius: '8px',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
            color: 'var(--text-title)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer'
          }}
        >
          🔀 Mezclar
        </button>
      </div>

      <div style={{ height: '6px', borderRadius: '999px', background: 'var(--bg-subtle)', overflow: 'hidden' }}>
        <div style={{ width: `${progress}%`, height: '100%', background: '#7c3aed', transition: 'width 0.2s ease' }} />
      </div>

      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        style={{
          width: '100%',
          minHeight: '210px',
          padding: '1.75rem 1.5rem',
          borderRadius: '18px',
          border: flipped ? '2px solid #16a34a' : '2px solid #7c3aed',
          background: flipped ? 'rgba(22, 163, 74, 0.08)' : 'rgba(124, 58, 237, 0.07)',
          color: 'var(--text-title)',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: '0.75rem',
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
          transition: 'all 0.2s ease'
        }}
      >
        <span style={{
          fontSize: '0.74rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: flipped ? '#15803d' : '#6d28d9'
        }}>
          {flipped ? '✅ Respuesta (pulsa para ver pregunta)' : '❓ Pregunta (pulsa para voltear)'}
        </span>
        <div style={{ fontSize: '1.08rem', fontWeight: 600, lineHeight: 1.55, maxWidth: '620px' }}>
          {flipped ? current.back : current.front}
        </div>
      </button>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          style={{
            padding: '0.48rem 0.95rem', borderRadius: '10px',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
            color: 'var(--text-title)', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
          }}
        >
          ← Anterior
        </button>

        <div style={{ display: 'flex', gap: '0.45rem' }}>
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            style={{
              padding: '0.48rem 0.95rem', borderRadius: '10px', border: 'none',
              background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
            }}
          >
            🔄 Voltear
          </button>
          <button
            type="button"
            onClick={toggleKnown}
            style={{
              padding: '0.48rem 0.95rem', borderRadius: '10px',
              border: '1px solid rgba(22, 163, 74, 0.4)',
              background: known.has(index) ? '#16a34a' : 'rgba(22, 163, 74, 0.1)',
              color: known.has(index) ? '#fff' : '#15803d',
              fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
            }}
          >
            {known.has(index) ? '✅ Dominada' : 'Marcar dominada'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => goTo(index + 1)}
          style={{
            padding: '0.48rem 0.95rem', borderRadius: '10px',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
            color: 'var(--text-title)', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
          }}
        >
          Siguiente →
        </button>
      </div>
    </div>
  );
}
