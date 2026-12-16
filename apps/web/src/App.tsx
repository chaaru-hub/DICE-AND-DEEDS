import { Link, Navigate, Route, Routes } from 'react-router';
import { AdminPage } from './admin/AdminPage';
import type { AdminData } from './admin/dataSource';
import { Button, Notice } from './admin/ui';
import { useAuth } from './auth/AuthProvider';
import { configError } from './lib/supabase';
import { LoginPage } from './pages/LoginPage';

function Header() {
  const auth = useAuth();
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 font-semibold">
          <img src="/favicon.svg" alt="" className="size-6" />
          Dice and Deeds
        </Link>
        {auth.status === 'signed-in' && (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-ink-soft">
              Signed in as <span className="font-medium text-ink">{auth.username ?? auth.session?.user.email}</span>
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
  if (auth.status === 'signed-out') return <Navigate to="/login" replace />;
  return (
    <div className="max-w-xl pt-6">
      <h1 className="text-2xl font-semibold tracking-tight">Welcome{auth.username ? `, ${auth.username}` : ''}</h1>
      <p className="mt-2 text-ink-soft">The game board lives here once it is built. Admins can see every game in the report.</p>
      <Link to="/admin" className="mt-4 inline-block font-medium text-felt underline underline-offset-4">
        Open the admin report
      </Link>
    </div>
  );
}

export function App({ adminData }: { adminData: AdminData }) {
  return (
    <div className="min-h-screen">
      <Header />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {configError ? (
          <Notice tone="danger" title="The app is not configured">
            {configError}
          </Notice>
        ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin" element={<AdminPage data={adminData} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
    </div>
  );
}
