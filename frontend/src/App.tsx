import { useEffect, useState } from 'react';
import { ToastProvider } from './components/Toast';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { InteractiveDemo } from './components/InteractiveDemo';
import { HowItWorks } from './components/HowItWorks';
import { Features } from './components/Features';
import { TechVisualization } from './components/TechVisualization';
import { Footer } from './components/Footer';
import { DashboardLayout, type AppTab } from './components/DashboardLayout';
import { DashboardHome } from './pages/DashboardHome';
import { LibraryPage } from './pages/LibraryPage';
import { CreateStudioPage } from './pages/CreateStudioPage';
import { PlayerPage } from './pages/PlayerPage';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilesPage } from './pages/ProfilesPage';
import { SettingsPage } from './pages/SettingsPage';
import { ModelManagerPage } from './pages/ModelManagerPage';
import type { Book, GenerationConfig } from './types';

function VoxTaleApp() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('voxtale_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [mode, setMode] = useState<'landing' | 'app'>('landing');
  const [tab, setTab] = useState<AppTab>('dashboard');
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [studioBook, setStudioBook] = useState<Book | null>(null);
  const [appliedProfile, setAppliedProfile] = useState<GenerationConfig | null>(null);
  const [resumeState, setResumeState] = useState<{ chapterId?: string; position?: number }>({});

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('voxtale_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  const openApp = (nextTab: AppTab = 'dashboard') => {
    setMode('app');
    setTab(nextTab);
    if (nextTab === 'create') {
      setStudioBook(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBook = (book: Book) => {
    if (book.status === 'ready') {
      setActiveBookId(book.id);
      setResumeState({});
      setMode('app');
      setTab('player');
    } else {
      setStudioBook(book);
      setMode('app');
      setTab('create');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exploreDemo = () => {
    document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' });
  };

  if (mode === 'landing') {
    return (
      <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0E110F] bg-grid-pattern text-[#111312] dark:text-[#F2F4F2]">
        <Navbar
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((v) => !v)}
          onOpenApp={(t) => openApp(t || 'dashboard')}
        />
        <main>
          <Hero onCreate={() => openApp('create')} onExploreDemo={exploreDemo} />
          <InteractiveDemo />
          <HowItWorks />
          <Features />
          <TechVisualization />
        </main>
        <Footer onOpenApp={(t) => openApp(t || 'dashboard')} />
      </div>
    );
  }

  return (
    <DashboardLayout
      activeTab={tab}
      onSelectTab={(t) => {
        setTab(t);
        if (t === 'create') setStudioBook(null);
      }}
      onGoLanding={() => {
        setMode('landing');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((v) => !v)}
    >
      {tab === 'dashboard' && (
        <DashboardHome
          onCreate={() => openApp('create')}
          onOpenLibrary={() => setTab('library')}
          onOpenSettings={() => setTab('settings')}
          onOpenBook={openBook}
        />
      )}
      {tab === 'library' && (
        <LibraryPage onCreate={() => openApp('create')} onOpenBook={openBook} />
      )}
      {tab === 'create' && (
        <CreateStudioPage
          key={studioBook?.id || 'new'}
          initialBook={studioBook}
          appliedProfileConfig={appliedProfile}
          onFinished={(generatedBook) => {
            setActiveBookId(generatedBook.id);
            setResumeState({});
            setTab('player');
          }}
          onOpenModels={() => setTab('models')}
        />
      )}
      {tab === 'player' && activeBookId && (
        <PlayerPage
          bookId={activeBookId}
          initialChapterId={resumeState.chapterId}
          initialPosition={resumeState.position}
          onBack={() => setTab('library')}
          onReconfigure={(b) => {
            setStudioBook(b);
            setTab('create');
          }}
        />
      )}
      {tab === 'history' && (
        <HistoryPage
          onResume={(bId, chId, pos) => {
            setActiveBookId(bId);
            setResumeState({ chapterId: chId, position: pos });
            setTab('player');
          }}
        />
      )}
      {tab === 'profiles' && (
        <ProfilesPage
          onApplyProfile={(cfg) => {
            setAppliedProfile(cfg);
            setStudioBook(null);
            setTab('create');
          }}
        />
      )}
      {tab === 'models' && <ModelManagerPage />}
      {tab === 'settings' && <SettingsPage />}
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <VoxTaleApp />
    </ToastProvider>
  );
}
