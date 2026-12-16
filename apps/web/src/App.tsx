import { Link, Navigate, Route, Routes } from 'react-router';
import { useAuth } from './auth/AuthProvider';
import { Button, Loading, Notice } from './components/ui';
import { BoardPreview } from './game/BoardPreview';
import { PlayPage } from './game/PlayPage';
import { configError } from './lib/supabase';
import { LoginPage } from './pages/LoginPage';

function Header() {
  const auth = useAuth();
  return (
    <header className="border-b border-line bg-surface">
      <div className="flex h-14 items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 font-semibold">
          <img src="/favicon.svg" alt="" className="size-6" />
          Dice and Deeds
        </Link>
        {auth.status === 'signed-in' && (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-ink-soft">
              Signed in as <span className="font-medium text-ink">{auth.username ?? auth.email}</span>
            </span>
            <Button onClick={() => void auth.signOut()}>Sign out</Button>
          </div>
        )}
      </div>
    </header>
  );
}

function Home() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading what="your account" />;
  if (auth.status === 'signed-out') return <Navigate to="/login" replace />;
  return <PlayPage />;
}

export function App() {
  return (
    <div className="min-h-screen">
      <Header />
      {configError ? (
        <main className="mx-auto max-w-3xl px-4 py-8">
          <Notice tone="danger" title="The app is not configured">
            {configError}
          </Notice>
        </main>
      ) : (
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route
              path="/login"
              element={
                <div className="px-4 py-8">
                  <LoginPage />
                </div>
              }
            />
            {import.meta.env.DEV && <Route path="/dev/board" element={<BoardPreview />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      )}
    </div>
  );
}
