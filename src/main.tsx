import { createRoot } from 'react-dom/client';
import '@fontsource/shippori-mincho/400.css';
import '@fontsource/shippori-mincho/600.css';
import '@fontsource/zen-kaku-gothic-new/400.css';
import '@fontsource/zen-kaku-gothic-new/500.css';
import '@fontsource/zen-kaku-gothic-new/700.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import './styles/base.css';
import './styles/views.css';
import { Boot } from './app/Boot';
import { applyTheme } from './theme/theme';
import { bootSettings } from './settings/settings';
import { isDesktop } from './desktop/desktop';

// apply the saved theme before first paint (no flash of the default colours)
applyTheme(bootSettings().theme);

createRoot(document.getElementById('root')!).render(<Boot />);

// Offline support: cache app shell + data after first load (production web builds only;
// the desktop app ships its files locally and doesn't need a service worker).
if ('serviceWorker' in navigator && import.meta.env.PROD && !isDesktop) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {});
  });
}
