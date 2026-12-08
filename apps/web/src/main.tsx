import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// PWA: register the service worker in production builds only, so Vite
// dev never serves a stale cached shell while iterating.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline support is a nice-to-have; the app works without it */
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
