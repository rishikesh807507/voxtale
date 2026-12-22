import { AudioLines, BrainCircuit, FileUp, Headphones } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Upload your PDF',
    desc: 'Drag in any book, paper, or scanned document. VoxTale extracts text, metadata, and chapter headings cleanly.',
    icon: FileUp,
  },
  {
    num: '02',
    title: 'AI understands the story',
    desc: 'Local context and emotion models identify dialogue, speakers, tension, pauses, and character continuity.',
    icon: BrainCircuit,
  },
  {
    num: '03',
    title: 'Generate expressive narration',
    desc: 'Pick your content format and atmosphere, preview a real sample, then synthesize chapter-wise audio locally.',
    icon: AudioLines,
  },
  {
    num: '04',
    title: 'Listen to your audiobook',
    desc: 'Play with synchronized text, bookmarks, sleep timer, speed controls, and instant WAV downloads.',
    icon: Headphones,
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="py-16 sm:py-24 px-4 sm:px-6 border-t border-[#E8E9E5] dark:border-[#1E2420]">
      <div className="max-w-6xl mx-auto">
        <div className="max-w-xl mb-10 sm:mb-12">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
            How VoxTale Works
          </p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#111312] dark:text-white">
            From static pages to living sound.
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {STEPS.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.num}
                className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 sm:p-6 shadow-card hover:shadow-soft hover:border-[#CFD2CC] dark:hover:border-[#343D37] transition-all"
              >
                <div className="flex items-center justify-between mb-6">
                  <div className="w-10 h-10 rounded-xl bg-[#F2F4F1] dark:bg-[#1D241F] border border-[#E5E6E2] dark:border-[#2A322C] flex items-center justify-center text-[#163026] dark:text-[#6FA98E]">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-semibold tracking-wider text-[#8A908C] tabular-nums">
                    {s.num}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-[#111312] dark:text-white">{s.title}</h3>
                <p className="mt-2 text-sm text-[#5C625E] dark:text-[#A1A8A3] leading-relaxed">
                  {s.desc}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
