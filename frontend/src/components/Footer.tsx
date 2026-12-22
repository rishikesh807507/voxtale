import { useState } from 'react';
import { Github, X } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface FooterProps {
  onOpenApp: (tab?: 'dashboard' | 'library' | 'create' | 'settings') => void;
}

type InfoKey = 'docs' | 'about' | 'privacy' | null;

const INFO_CONTENT: Record<Exclude<InfoKey, null>, { title: string; body: string }> = {
  docs: {
    title: 'Documentation',
    body: 'VoxTale processes PDFs locally through a FastAPI backend, SQLite database, and pluggable local AI engines. Configure Ollama (qwen3:1.7b, llama3.2:1b, gemma3:1b), DistilRoBERTa emotion detection, Piper TTS, OpenVoice V2, or Windows Speech directly inside Settings & Models.',
  },
  about: {
    title: 'About VoxTale',
    body: 'VoxTale is an AI-powered, context-aware audiobook studio designed for expressive local narration without paid APIs or cloud lock-in. It features the Narration Experience Studio with 6 content formats and 9 scene-aware narration atmospheres.',
  },
  privacy: {
    title: 'Privacy Policy',
    body: 'All uploaded PDFs, extracted transcripts, character registries, SQLite records, and generated WAV audiobooks stay strictly on your local machine. VoxTale sends zero document contents to external servers.',
  },
};

export function Footer({ onOpenApp }: FooterProps) {
  const [modal, setModal] = useState<InfoKey>(null);

  return (
    <footer className="border-t border-[#E5E6E2] dark:border-[#232925] bg-white dark:bg-[#111512]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 flex flex-col md:flex-row md:items-center justify-between gap-8">
        <div>
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-6 h-6" />
            <span className="font-semibold text-[#111312] dark:text-white">VoxTale</span>
          </div>
          <p className="mt-2 text-xs text-[#6B716D] dark:text-[#8E9690] max-w-xs">
            Local, emotionally intelligent audiobook generation. Your documents, your stories, kept private on your device.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-[#565C58] dark:text-[#A1A8A3]">
          <button type="button" onClick={() => onOpenApp('dashboard')} className="hover:text-[#111312] dark:hover:text-white transition-colors">
            Dashboard
          </button>
          <button type="button" onClick={() => onOpenApp('create')} className="hover:text-[#111312] dark:hover:text-white transition-colors">
            Studio
          </button>
          <button type="button" onClick={() => onOpenApp('library')} className="hover:text-[#111312] dark:hover:text-white transition-colors">
            Library
          </button>
          <button type="button" onClick={() => setModal('docs')} className="hover:text-[#111312] dark:hover:text-white transition-colors">
            Documentation
          </button>
          <button type="button" onClick={() => setModal('about')} className="hover:text-[#111312] dark:hover:text-white transition-colors">
            About
          </button>
          <button type="button" onClick={() => setModal('privacy')} className="hover:text-[#111312] dark:hover:text-white transition-colors">
            Privacy
          </button>
          <a
            href="https://github.com/rishikesh807507/voxtale"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-[#111312] dark:hover:text-white transition-colors"
          >
            <Github className="w-4 h-4" />
            GitHub
          </a>
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setModal(null)}>
          <div
            className="max-w-md w-full rounded-2xl border border-[#E5E6E2] dark:border-[#2B332D] bg-white dark:bg-[#151916] p-6 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-semibold text-[#111312] dark:text-white">
                {INFO_CONTENT[modal].title}
              </h3>
              <button type="button" onClick={() => setModal(null)} className="text-[#8A908C] hover:text-[#111312] dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[#4F5551] dark:text-[#B4BBB6] leading-relaxed">
              {INFO_CONTENT[modal].body}
            </p>
          </div>
        </div>
      )}
    </footer>
  );
}
