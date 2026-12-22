import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Cpu,
  LayoutDashboard,
  Menu,
  Moon,
  PlusCircle,
  Settings,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';

export type AppTab = 'dashboard' | 'create' | 'library' | 'models' | 'history' | 'profiles' | 'settings' | 'player';

interface DashboardLayoutProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onGoLanding: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: Exclude<AppTab, 'player'>; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'create', label: 'Create Audiobook', icon: PlusCircle },
  { id: 'library', label: 'My Library', icon: BookOpen },
  { id: 'models', label: 'Model Manager', icon: Cpu },
  { id: 'history', label: 'Listening History', icon: Clock },
  { id: 'profiles', label: 'Narrator Profiles', icon: Sliders },
  { id: 'settings', label: 'Settings & Models', icon: Settings },
];

export function DashboardLayout({
  activeTab,
  onSelectTab,
  onGoLanding,
  darkMode,
  onToggleDark,
  children,
}: DashboardLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const renderNav = (mobile = false) => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#E8E9E5] dark:border-[#232925]">
        <button type="button" onClick={onGoLanding} className="flex items-center gap-2.5">
          <BrandMark />
          <span className="font-semibold tracking-tight text-[16px] text-[#111312] dark:text-white">
            VoxTale
          </span>
        </button>
        {mobile && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="p-1.5 rounded-lg text-[#6B716D] hover:text-[#111312] dark:hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id || (activeTab === 'player' && item.id === 'library');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                active
                  ? 'bg-[#163026] text-white dark:bg-[#2A5946]'
                  : 'text-[#4B524E] dark:text-[#A9B0AC] hover:bg-[#F1F2EE] dark:hover:bg-[#1C221E] hover:text-[#111312] dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#E8E9E5] dark:border-[#232925] space-y-1.5">
        <button
          type="button"
          onClick={onToggleDark}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-[#4B524E] dark:text-[#A9B0AC] hover:bg-[#F1F2EE] dark:hover:bg-[#1C221E] transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {darkMode ? 'Light mode' : 'Dark mode'}
        </button>
        <button
          type="button"
          onClick={onGoLanding}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-[#4B524E] dark:text-[#A9B0AC] hover:bg-[#F1F2EE] dark:hover:bg-[#1C221E] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to home
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] dark:bg-[#0E110F] bg-grid-pattern">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[#E5E6E2] dark:border-[#232925] bg-white dark:bg-[#141815] sticky top-0 h-screen">
        {renderNav()}
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-64 max-w-[82vw] bg-white dark:bg-[#141815] h-full shadow-xl z-10">
            {renderNav(true)}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile top header */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between border-b border-[#E5E6E2] dark:border-[#232925] bg-white/95 dark:bg-[#141815]/95 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="p-1.5 rounded-lg text-[#111312] dark:text-white"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BrandMark className="w-6 h-6" />
            <span className="font-semibold text-[15px] text-[#111312] dark:text-white">VoxTale</span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('create')}
            className="px-3 py-1.5 rounded-lg bg-[#163026] text-white text-xs font-medium"
          >
            New PDF
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-28 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
