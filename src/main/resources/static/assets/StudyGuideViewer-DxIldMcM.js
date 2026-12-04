import{r as p,j as t}from"./vendor-react-CJPV2K0I.js";import{M as v,r as k}from"./vendor-markdown-Dngx-yxl.js";function w(d){if(!d)return[];if(Array.isArray(d))return d.map(e=>({front:String((e==null?void 0:e.front)||(e==null?void 0:e.question)||(e==null?void 0:e.pregunta)||"").trim(),back:String((e==null?void 0:e.back)||(e==null?void 0:e.answer)||(e==null?void 0:e.respuesta)||"").trim()})).filter(e=>e.front&&e.back);const l=String(d).trim(),i=l.indexOf("["),m=l.lastIndexOf("]");if(i>=0&&m>i)try{const e=JSON.parse(l.slice(i,m+1));if(Array.isArray(e)){const s=e.map(r=>({front:String((r==null?void 0:r.front)||(r==null?void 0:r.question)||(r==null?void 0:r.pregunta)||"").trim(),back:String((r==null?void 0:r.back)||(r==null?void 0:r.answer)||(r==null?void 0:r.respuesta)||"").trim()})).filter(r=>r.front&&r.back);if(s.length>0)return s}}catch{}const o=[],g=/\*\*Pregunta:\*\*\s*([\s\S]*?)(?:\n|\r\n)\s*[-*]?\s*\*\*Respuesta:\*\*\s*([\s\S]*?)(?=(?:\n\s*(?:---|###|\*\*Tarjeta|\*\*Pregunta:)|$))/gi;let u;for(;(u=g.exec(l))!==null;){const e=u[1].trim(),s=u[2].trim();e&&s&&o.push({front:e,back:s})}return o}function z({cards:d=[],title:l="Flashcards de estudio"}){const[i,m]=p.useState(d),[o,g]=p.useState(0),[u,e]=p.useState(!1),[s,r]=p.useState(()=>new Set);if(p.useMemo(()=>{m(d),g(0),e(!1),r(new Set)},[d]),!i||i.length===0)return t.jsx("div",{style:{padding:"1rem",color:"var(--text-muted)",fontSize:"0.9rem"},children:"No se encontraron tarjetas válidas."});const b=i[Math.min(o,i.length-1)],c=Math.round((o+1)/i.length*100),x=n=>{e(!1),g((n+i.length)%i.length)},h=()=>{const n=[...i];for(let a=n.length-1;a>0;a--){const f=Math.floor(Math.random()*(a+1));[n[a],n[f]]=[n[f],n[a]]}m(n),g(0),e(!1)},y=()=>{r(n=>{const a=new Set(n);return a.has(o)?a.delete(o):a.add(o),a})};return t.jsxs("div",{style:{display:"flex",flexDirection:"column",gap:"0.9rem"},children:[t.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:"0.5rem"},children:[t.jsxs("div",{style:{fontSize:"0.84rem",fontWeight:700,color:"var(--text-muted)"},children:["🃏 ",l," · Tarjeta ",o+1," de ",i.length," · ✅ ",s.size," dominadas"]}),t.jsx("button",{type:"button",onClick:h,style:{padding:"0.32rem 0.7rem",borderRadius:"8px",border:"1px solid var(--border-subtle)",background:"var(--bg-subtle)",color:"var(--text-title)",fontSize:"0.78rem",fontWeight:700,cursor:"pointer"},children:"🔀 Mezclar"})]}),t.jsx("div",{style:{height:"6px",borderRadius:"999px",background:"var(--bg-subtle)",overflow:"hidden"},children:t.jsx("div",{style:{width:`${c}%`,height:"100%",background:"#7c3aed",transition:"width 0.2s ease"}})}),t.jsxs("button",{type:"button",onClick:()=>e(n=>!n),style:{width:"100%",minHeight:"210px",padding:"1.75rem 1.5rem",borderRadius:"18px",border:u?"2px solid #16a34a":"2px solid #7c3aed",background:u?"rgba(22, 163, 74, 0.08)":"rgba(124, 58, 237, 0.07)",color:"var(--text-title)",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",textAlign:"center",gap:"0.75rem",boxShadow:"0 8px 24px rgba(15, 23, 42, 0.08)",transition:"all 0.2s ease"},children:[t.jsx("span",{style:{fontSize:"0.74rem",fontWeight:800,textTransform:"uppercase",letterSpacing:"0.06em",color:u?"#15803d":"#6d28d9"},children:u?"✅ Respuesta (pulsa para ver pregunta)":"❓ Pregunta (pulsa para voltear)"}),t.jsx("div",{style:{fontSize:"1.08rem",fontWeight:600,lineHeight:1.55,maxWidth:"620px"},children:u?b.back:b.front})]}),t.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"0.5rem",flexWrap:"wrap"},children:[t.jsx("button",{type:"button",onClick:()=>x(o-1),style:{padding:"0.48rem 0.95rem",borderRadius:"10px",border:"1px solid var(--border-subtle)",background:"var(--bg-card)",color:"var(--text-title)",fontWeight:700,fontSize:"0.84rem",cursor:"pointer"},children:"← Anterior"}),t.jsxs("div",{style:{display:"flex",gap:"0.45rem"},children:[t.jsx("button",{type:"button",onClick:()=>e(n=>!n),style:{padding:"0.48rem 0.95rem",borderRadius:"10px",border:"none",background:"#7c3aed",color:"#fff",fontWeight:700,fontSize:"0.84rem",cursor:"pointer"},children:"🔄 Voltear"}),t.jsx("button",{type:"button",onClick:y,style:{padding:"0.48rem 0.95rem",borderRadius:"10px",border:"1px solid rgba(22, 163, 74, 0.4)",background:s.has(o)?"#16a34a":"rgba(22, 163, 74, 0.1)",color:s.has(o)?"#fff":"#15803d",fontWeight:700,fontSize:"0.84rem",cursor:"pointer"},children:s.has(o)?"✅ Dominada":"Marcar dominada"})]}),t.jsx("button",{type:"button",onClick:()=>x(o+1),style:{padding:"0.48rem 0.95rem",borderRadius:"10px",border:"1px solid var(--border-subtle)",background:"var(--bg-card)",color:"var(--text-title)",fontWeight:700,fontSize:"0.84rem",cursor:"pointer"},children:"Siguiente →"})]})]})}function W({content:d="",pdfUrl:l=""}){return t.jsxs("div",{className:"study-guide-md",style:{fontSize:"0.94rem",lineHeight:1.65,color:"var(--text-main)"},children:[t.jsx("style",{children:`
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
      `}),l&&t.jsx("div",{style:{display:"flex",justifyContent:"flex-end",marginBottom:"0.6rem"},children:t.jsx("a",{href:l,target:"_blank",rel:"noreferrer",style:{padding:"0.36rem 0.78rem",borderRadius:"8px",border:"1px solid var(--border-subtle)",background:"var(--bg-subtle)",color:"var(--text-title)",fontWeight:700,fontSize:"0.8rem",textDecoration:"none"},children:"📄 Abrir / Imprimir PDF"})}),t.jsx(v,{remarkPlugins:[k],children:d})]})}export{z as F,W as S,w as p};
