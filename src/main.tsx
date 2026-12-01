import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { store } from './appStore';
import type { Store } from './store';

// In development, expose the store so end-to-end tests can inspect the board.
if (import.meta.env.DEV) {
  (window as unknown as { __whiteboard: Store }).__whiteboard = store;
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
