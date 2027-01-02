import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import App from './App.js';
import { reloadOnStaleChunkOnce } from './lib/routePrefetch.js';

// Automatically recover once if stale chunk manifests fail after a new deployment
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnStaleChunkOnce()) {
    event.preventDefault();
  }
});

// Register Service Worker only in production builds to avoid stale local dev caching
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => undefined))
      .catch(() => undefined);
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root mount element #root not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
