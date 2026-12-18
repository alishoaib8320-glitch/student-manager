import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
import './styles/fonts.css';
import './styles/student-feature.css';
import './styles/theme.css';
import './styles/oauth.css';
import './styles/student-profiles.css';

// Apply persisted theme before first paint to avoid a flash of the wrong theme.
try {
  const stored = localStorage.getItem('sm_theme');
  if (stored === 'dark' || stored === 'light') {
    document.documentElement.setAttribute('data-theme', stored);
  } else {
    document.documentElement.setAttribute('data-theme', 'light');
  }
} catch {
  document.documentElement.setAttribute('data-theme', 'light');
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
