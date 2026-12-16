import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { supabaseAdminData } from './admin/dataSource';
import { AuthProvider } from './auth/AuthProvider';
import { supabase } from './lib/supabase';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App adminData={supabaseAdminData(supabase)} />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
