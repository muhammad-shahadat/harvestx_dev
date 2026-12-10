import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { GoogleOAuthProvider } from '@react-oauth/google';
import './index.css';
import './i18n';
import App from './App';
import { queryClient } from './lib/queryClient';
import { startSessionSync } from './lib/session';
import { initSocket } from './lib/socket';
import { bootstrapSession } from './features/auth/api';
import { initTheme } from './stores/uiStore';

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

initTheme();
startSessionSync();
initSocket();
bootstrapSession();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {googleClientId ? (
        <GoogleOAuthProvider clientId={googleClientId}>
          <App />
        </GoogleOAuthProvider>
      ) : (
        <App />
      )}
    </QueryClientProvider>
  </StrictMode>,
);
