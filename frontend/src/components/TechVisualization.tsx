import { useState } from 'react';

const NODES = [
  {
    id: 'pdf',
    label: 'PDF Text',
    sub: 'PyMuPDF + OCR',
    detail: 'Extracts layout-aware paragraphs, metadata, and chapter headings with optional Tesseract OCR for scanned pages.',
    x: 90,
    y: 120,
  },
  {
    id: 'context',
    label: 'Context',
    sub: 'Ollama / Qwen3',
    detail: 'Transforms content according to your chosen edition (Complete, Concise, Summary, Simplified, Study, Revision) and analyzes scene flow.',
    x: 270,
    y: 62,
  },
  {
    id: 'emotion',
    label: 'Emotion',
    sub: 'DistilRoBERTa',
    detail: 'Scores anger, joy, fear, sadness, surprise, sarcasm, and excitement using local inference or transparent fallback.',
    x: 270,
    y: 178,
  },
  {
    id: 'characters',
    label: 'Characters',
    sub: 'Voice Registry',
    detail: 'Maintains speaker identity across chapters so every character keeps their assigned local voice and pitch profile.',
    x: 455,
    y: 120,
  },
  {
    id: 'voice',
    label: 'Voice Engine',
    sub: 'OpenVoice / Piper / SAPI',
    detail: 'Adapts emotion JSON into real speech controls: rate, pitch, volume, pauses, emphasis, and optional ambient soundscapes.',
    x: 635,
    y: 120,
  },
];

export function TechVisualization() {
  const [selected, setSelected] = useState(NODES[1].id);
  const active = NODES.find((n) => n.id === selected) || NODES[0];

  return (
    <section className="py-16 sm:py-24 px-4 sm:px-6 border-t border-[#E8E9E5] dark:border-[#1E2420]">
      <div className="max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
            Local AI Pipeline
          </p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#111312] dark:text-white">
            How every signal connects.
          </h2>
          <p className="mt-2 text-sm text-[#5C625E] dark:text-[#A1A8A3]">
            Select any stage to see how VoxTale turns plain PDF text into expressive narration locally.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 sm:p-8 shadow-soft">
          <div className="overflow-x-auto pb-2">
            <svg viewBox="0 0 725 240" className="w-full min-w-[560px] h-auto" role="img" aria-label="VoxTale local AI pipeline diagram">
              <defs>
                <marker id="vt-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" fill="#9AA19C" />
                </marker>
              </defs>
              {/* Edges */}
              <path d="M148 112 C 185 112, 185 62, 208 62" fill="none" stroke="#CFD3CE" strokeWidth="1.6" markerEnd="url(#vt-arrow)" />
              <path d="M148 128 C 185 128, 185 178, 208 178" fill="none" stroke="#CFD3CE" strokeWidth="1.6" markerEnd="url(#vt-arrow)" />
              <path d="M332 62 C 365 62, 365 110, 392 110" fill="none" stroke="#CFD3CE" strokeWidth="1.6" markerEnd="url(#vt-arrow)" />
              <path d="M332 178 C 365 178, 365 130, 392 130" fill="none" stroke="#CFD3CE" strokeWidth="1.6" markerEnd="url(#vt-arrow)" />
              <path d="M518 120 L 570 120" fill="none" stroke="#CFD3CE" strokeWidth="1.6" markerEnd="url(#vt-arrow)" />

              {NODES.map((n) => {
                const isSel = n.id === selected;
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x - 62}, ${n.y - 30})`}
                    onClick={() => setSelected(n.id)}
                    className="cursor-pointer"
                  >
                    <rect
                      width="124"
                      height="60"
                      rx="14"
                      fill={isSel ? '#163026' : '#FAF9F6'}
                      stroke={isSel ? '#163026' : '#D9DCD7'}
                      strokeWidth="1.5"
                    />
                    <text
                      x="62"
                      y="27"
                      textAnchor="middle"
                      fontSize="12.5"
                      fontWeight="600"
                      fill={isSel ? '#FFFFFF' : '#111312'}
                    >
                      {n.label}
                    </text>
                    <text
                      x="62"
                      y="44"
                      textAnchor="middle"
                      fontSize="10"
                      fill={isSel ? '#C8DCD2' : '#6A706C'}
                    >
                      {n.sub}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-4 pt-4 border-t border-[#EFEFED] dark:border-[#232925] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
                {active.label} · {active.sub}
              </span>
              <p className="text-sm text-[#4B524E] dark:text-[#B4BBB6] mt-1">{active.detail}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
