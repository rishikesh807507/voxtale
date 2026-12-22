import { useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface NavbarProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onOpenApp: (tab?: 'dashboard' | 'library' | 'create') => void;
}

export function Navbar({ darkMode, onToggleDark, onOpenApp }: NavbarProps) {
  const [open, setOpen] = useState(false);

  const navLinks = [
    { label: 'Home', href: '#home' },
    { label: 'Features', href: '#features' },
    { label: 'How it works', href: '#how-it-works' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#E5E6E2]/90 dark:border-[#252B27] bg-[#FAF9F6]/90 dark:bg-[#0E110F]/90 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <a href="#home" className="flex items-center gap-2.5">
          <BrandMark />
          <span className="font-semibold tracking-tight text-[17px] text-[#111312] dark:text-white">
            VoxTale
          </span>
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm text-[#4F5551] dark:text-[#B4BBB6]">
          {navLinks.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="hover:text-[#111312] dark:hover:text-white transition-colors"
            >
              {l.label}
            </a>
          ))}
          <button
            type="button"
            onClick={() => onOpenApp('library')}
            className="hover:text-[#111312] dark:hover:text-white transition-colors"
          >
            My Audiobooks
          </button>
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleDark}
            className="p-2 rounded-lg border border-[#E5E6E2] dark:border-[#252B27] text-[#4F5551] dark:text-[#B4BBB6] hover:bg-white dark:hover:bg-[#191E1B] transition-colors"
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => onOpenApp('dashboard')}
            className="px-3.5 py-2 text-sm font-medium text-[#111312] dark:text-[#E5E8E6] hover:text-[#163026] transition-colors"
          >
            Open Studio
          </button>
          <button
            type="button"
            onClick={() => onOpenApp('create')}
            className="px-4 py-2 rounded-lg bg-[#163026] hover:bg-[#1F4234] dark:bg-[#2A5946] dark:hover:bg-[#346C55] text-white text-sm font-medium transition-colors"
          >
            Get Started
          </button>
        </div>

        <div className="flex md:hidden items-center gap-2">
          <button
            type="button"
            onClick={onToggleDark}
            className="p-2 rounded-lg border border-[#E5E6E2] dark:border-[#252B27] text-[#4F5551] dark:text-[#B4BBB6]"
            aria-label="Toggle theme"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="p-2 rounded-lg border border-[#E5E6E2] dark:border-[#252B27] text-[#111312] dark:text-white"
            aria-label="Toggle menu"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="md:hidden border-t border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] px-4 py-4 space-y-2">
          {navLinks.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className="block py-2 text-sm font-medium text-[#111312] dark:text-[#EAECEB]"
            >
              {l.label}
            </a>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenApp('library');
            }}
            className="block w-full text-left py-2 text-sm font-medium text-[#111312] dark:text-[#EAECEB]"
          >
            My Audiobooks
          </button>
          <div className="pt-2 border-t border-[#E5E6E2] dark:border-[#252B27] flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenApp('dashboard');
              }}
              className="w-full py-2.5 rounded-lg border border-[#E5E6E2] dark:border-[#2E3630] text-sm font-medium text-[#111312] dark:text-white"
            >
              Open Studio
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenApp('create');
              }}
              className="w-full py-2.5 rounded-lg bg-[#163026] text-white text-sm font-medium"
            >
              Get Started
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
