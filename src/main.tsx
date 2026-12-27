import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Settings } from './game/SettingsWindow.tsx';
import './index.css';
import { isPhone } from './phone/isPhone.ts';

const root = createRoot(document.getElementById('root')!);
const phone = isPhone(window.matchMedia('(pointer: coarse)').matches, window.screen.width, window.screen.height);
/** The earlier game stays reachable for its remaining missions and the QA harness. */
const old = (query: URLSearchParams) => query.has('legacy') || query.has('qa');

async function page(query: URLSearchParams): Promise<ReactNode> {
  const mission = query.get('mission');
  if (mission === 'solar') {
    const { default: SolarApp } = await import('./solar/SolarApp.tsx');
    return <SolarApp open={query.get('world')} />;
  }
  if (mission === 'launch') {
    const { default: LaunchApp } = await import('./launch/LaunchApp.tsx');
    return <LaunchApp rocket={query.get('rocket')} />;
  }
  if (mission === 'hangar') {
    const { default: HangarApp } = await import('./hangar/HangarApp.tsx');
    return <HangarApp open={query.get('open')} />;
  }
  if (mission === 'dock' || mission === 'iss') {
    const { default: DockApp } = await import('./dock/DockApp.tsx');
    return <DockApp place={mission} />;
  }
  if (mission === 'dive') {
    const { default: DiveApp } = await import('./dive/DiveApp.tsx');
    return <DiveApp world={query.get('world')} />;
  }
  if (mission === 'moon' || mission === 'mars' || mission === 'free') {
    const { default: MoonApp } = await import('./moon/MoonApp.tsx');
    return <MoonApp mode={mission} world={query.get('world')} />;
  }
  const { default: FlightApp } = await import('./flight/FlightApp.tsx');
  return <FlightApp />;
}

/** Tells a screen reader that a link opened another page, which a browser only does for pages it loads itself. */
function Said({ visit }: { visit: number }) {
  const [title, setTitle] = useState('');
  useEffect(() => { if (visit > 1) setTitle(document.title); }, [visit]);
  return <p className="sr-only" role="status">{title}</p>;
}

const home = document.title;
let shown = 0;
async function show() {
  const visit = ++shown;
  const next = await page(new URLSearchParams(window.location.search));
  // Another link may have been followed while this page was loading.
  if (visit !== shown) return;
  document.title = home;
  // The key makes a page start afresh even when the next one is of the same kind.
  root.render(<><Fragment key={visit}>{next}</Fragment><Said visit={visit} /><Settings /></>);
}

/** Changes the page without loading a new one, because that would end full screen and stop the music. */
function follow(e: MouseEvent) {
  const link = (e.target as Element).closest?.('a');
  if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || link.target || link.hasAttribute('download')) return;
  const to = new URL(link.href);
  if (to.origin !== window.location.origin || to.pathname !== window.location.pathname || old(to.searchParams)) return;
  e.preventDefault();
  window.history.pushState(null, '', to);
  open();
}
/** After an update of the game the files of the page may have new names, so a failure loads everything again. */
const open = () => void show().catch(() => window.location.reload());

// The browser's right-click menu breaks the feeling of being inside a game.
document.addEventListener('contextmenu', (e) => e.preventDefault());

const query = new URLSearchParams(window.location.search);
if (!query.has('qa') && phone) {
  void import('./phone/PhoneApp.tsx').then(({ default: PhoneApp }) => root.render(<PhoneApp />));
} else if (old(query)) {
  void import('./App.tsx').then(({ default: App }) => root.render(<><App />{query.has('legacy') && <a className="gs-back gs-legacy" href="/">← New game</a>}</>));
} else {
  void show();
  document.addEventListener('click', follow);
  window.addEventListener('popstate', open);
}
