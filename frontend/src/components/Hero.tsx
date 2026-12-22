import { ArrowRight, Play, ShieldCheck } from 'lucide-react';

interface HeroProps {
  onCreate: () => void;
  onExploreDemo: () => void;
}

export function Hero({ onCreate, onExploreDemo }: HeroProps) {
  return (
    <section id="home" className="relative pt-14 sm:pt-20 pb-12 sm:pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#E5E6E2] dark:border-[#2A312C] bg-white dark:bg-[#151916] text-xs font-medium text-[#4B524E] dark:text-[#B4BBB6] shadow-card mb-6">
          <ShieldCheck className="w-3.5 h-3.5 text-[#163026] dark:text-[#6FA98E]" />
          100% Local AI · No Paid API Keys
        </div>

        <h1 className="text-[2.35rem] leading-[1.08] sm:text-6xl font-bold tracking-[-0.03em] text-[#111312] dark:text-white">
          Turn every page into an experience.
        </h1>

        <p className="mt-5 text-base sm:text-lg text-[#565C58] dark:text-[#A9B0AC] max-w-2xl mx-auto leading-relaxed">
          Not just read. Understood, felt and narrated. Transform your PDFs into emotionally intelligent audiobooks powered by AI.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] dark:bg-[#2A5946] dark:hover:bg-[#346C55] text-white text-sm font-medium shadow-soft transition-colors"
          >
            Create Your Audiobook
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onExploreDemo}
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl border border-[#DCDDDA] dark:border-[#2E3530] bg-white dark:bg-[#151916] hover:bg-[#F5F5F2] dark:hover:bg-[#1C221E] text-[#111312] dark:text-white text-sm font-medium transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Explore Demo
          </button>
        </div>

        <p className="mt-6 text-xs sm:text-sm tracking-wide text-[#727874] dark:text-[#868E89]">
          Your documents. Your stories. Brought to life.
        </p>
      </div>
    </section>
  );
}
