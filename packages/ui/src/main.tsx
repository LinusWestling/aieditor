import { APP_NAME } from '@aieditor/shared';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design/tokens.css';
import './design/components.css';
import './design/app.css';
import { Shell } from './shell/Shell.tsx';
import { AppProvider } from './state/app.tsx';
import { desktop } from './state/desktop.ts';
import { applyTheme, getThemePref, watchSystemTheme } from './state/theme.ts';

document.title = APP_NAME;
if (desktop?.platform === 'darwin') document.documentElement.dataset.shell = 'mac';
applyTheme(getThemePref());
watchSystemTheme();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <AppProvider>
      <Shell />
    </AppProvider>
  </StrictMode>,
);
