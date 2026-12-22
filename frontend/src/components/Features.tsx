import {
  BookOpenText,
  Cpu,
  HeartPulse,
  MessageSquareQuote,
  SlidersHorizontal,
  Timer,
  Users,
  Sparkles,
} from 'lucide-react';

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Context-aware narration',
    desc: 'Reads paragraph and scene context instead of isolated sentences so pacing and tone stay coherent.',
  },
  {
    icon: HeartPulse,
    title: 'Emotion recognition',
    desc: 'Detects anger, joy, fear, sadness, surprise, sarcasm, and excitement with intensity scoring.',
  },
  {
    icon: Users,
    title: 'Multiple character voices',
    desc: 'Assigns consistent voices and subtle pitch profiles to characters across every chapter.',
  },
  {
    icon: MessageSquareQuote,
    title: 'Intelligent dialogue detection',
    desc: 'Separates spoken lines from narration and links speaker attribution automatically.',
  },
  {
    icon: Timer,
    title: 'Natural pauses and emphasis',
    desc: 'Inserts context-driven pauses before tense beats and emphasizes meaningful phrases.',
  },
  {
    icon: BookOpenText,
    title: 'Chapter-wise audio generation',
    desc: 'Automatically detects headings and lets you edit or regenerate individual chapters anytime.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Custom narration styles',
    desc: 'Combine 6 content formats (Complete, Study, Summary...) with 9 distinct narration atmospheres.',
  },
  {
    icon: Cpu,
    title: 'Offline AI processing',
    desc: 'Runs locally with Ollama, DistilRoBERTa, Piper / SAPI, and SQLite. Zero mandatory subscriptions.',
  },
];

export function Features() {
  return (
    <section id="features" className="py-16 sm:py-24 px-4 sm:px-6 border-t border-[#E8E9E5] dark:border-[#1E2420]">
      <div className="max-w-6xl mx-auto">
        <div className="max-w-2xl mb-10 sm:mb-12">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
            Capabilities
          </p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#111312] dark:text-white">
            Built for how stories are actually felt.
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 shadow-card hover:shadow-soft transition-all"
              >
                <div className="w-9 h-9 rounded-lg bg-[#EBF1EE] dark:bg-[#1B2B23] text-[#163026] dark:text-[#6FA98E] flex items-center justify-center mb-4">
                  <Icon className="w-[18px] h-[18px]" />
                </div>
                <h3 className="text-[15px] font-semibold text-[#111312] dark:text-white">
                  {f.title}
                </h3>
                <p className="mt-1.5 text-sm text-[#5C625E] dark:text-[#9FA7A2] leading-relaxed">
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
