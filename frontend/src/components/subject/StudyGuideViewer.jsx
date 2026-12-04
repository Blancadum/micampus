import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Visor visual para Guías de Estudio estilo ficha/apunte de examen:
 * tablas con cabecera, callouts destacados, listas limpias y jerarquía clara.
 */
export default function StudyGuideViewer({ content = '', pdfUrl = '' }) {
  return (
    <div className="study-guide-md" style={{ fontSize: '0.94rem', lineHeight: 1.65, color: 'var(--text-main)' }}>
      <style>{`
        .study-guide-md > *:first-child { margin-top: 0; }
        .study-guide-md h1 {
          font-size: 1.3rem;
          margin: 0 0 0.85rem 0;
          padding-bottom: 0.5rem;
          border-bottom: 2px solid var(--border-subtle);
          color: var(--text-title);
        }
        .study-guide-md h2 {
          font-size: 1.05rem;
          margin: 1.35rem 0 0.6rem 0;
          padding: 0.42rem 0.75rem;
          border-radius: 9px;
          background: rgba(37, 99, 235, 0.08);
          border-left: 4px solid #2563eb;
          color: var(--text-title);
        }
        .study-guide-md h3 {
          font-size: 0.96rem;
          margin: 0.9rem 0 0.4rem 0;
          color: var(--text-title);
        }
        .study-guide-md p { margin: 0.45rem 0; }
        .study-guide-md ul, .study-guide-md ol {
          margin: 0.45rem 0 0.75rem 0;
          padding-left: 1.3rem;
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }
        .study-guide-md li strong { color: var(--text-title); }
        .study-guide-md blockquote {
          margin: 0.75rem 0;
          padding: 0.7rem 1rem;
          border-left: 4px solid #059669;
          background: rgba(16, 185, 129, 0.08);
          border-radius: 0 10px 10px 0;
          color: var(--text-title);
        }
        .study-guide-md blockquote p { margin: 0; }
        .study-guide-md table {
          width: 100%;
          border-collapse: collapse;
          margin: 0.75rem 0 1rem 0;
          font-size: 0.88rem;
          border: 1px solid var(--border-subtle);
          border-radius: 10px;
          overflow: hidden;
        }
        .study-guide-md th {
          background: var(--bg-subtle);
          color: var(--text-title);
          font-weight: 700;
          text-align: left;
          padding: 0.55rem 0.75rem;
          border-bottom: 1px solid var(--border-subtle);
        }
        .study-guide-md td {
          padding: 0.5rem 0.75rem;
          border-bottom: 1px solid var(--border-subtle);
          vertical-align: top;
        }
        .study-guide-md tr:last-child td { border-bottom: none; }
        .study-guide-md hr {
          border: none;
          border-top: 1px solid var(--border-subtle);
          margin: 1rem 0;
        }
      `}</style>
      {pdfUrl && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.6rem' }}>
          <a
            href={pdfUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              padding: '0.36rem 0.78rem', borderRadius: '8px',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)',
              color: 'var(--text-title)', fontWeight: 700, fontSize: '0.8rem', textDecoration: 'none'
            }}
          >
            📄 Abrir / Imprimir PDF
          </a>
        </div>
      )}
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
