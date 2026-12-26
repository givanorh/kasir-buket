import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import './styles.css';
import './tablet.css';
import { isNative } from './lib/session';
import { installErrorReporter } from './lib/errlog';
import { ErrorBoundary } from './components/ErrorBoundary';

installErrorReporter();
createRoot(document.getElementById('root')!).render(<ErrorBoundary><App /></ErrorBoundary>);

if (!isNative() && 'serviceWorker' in navigator && (location.protocol === 'https:' || (window as any).__KB_SW__)) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
