import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from './auth/AuthProvider';
import { Loading, Notice } from './components/ui';
import { BoardPreview } from './game/BoardPreview';
import { PlayPage } from './game/PlayPage';
import { configError } from './lib/supabase';
import { Landing } from './pages/Landing';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';

function Home() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading what="your account" />;
  if (auth.status === 'signed-out') return <Landing />;
  return <PlayPage />;
}

function Profile() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading what="your account" />;
  if (auth.status === 'signed-out') return <Navigate to="/login" replace />;
  return <ProfilePage />;
}

export function App() {
  if (configError) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <Notice tone="danger" title="The app is not configured">
          {configError}
        </Notice>
      </main>
    );
  }
  return (
    <main className="min-h-screen">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/profile" element={<Profile />} />
        {import.meta.env.DEV && <Route path="/dev/board" element={<BoardPreview />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
  );
}
