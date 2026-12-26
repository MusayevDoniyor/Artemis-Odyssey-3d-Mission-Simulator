import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Settings } from './game/SettingsWindow.tsx';
import './index.css';
import { isPhone } from './phone/isPhone.ts';

const root = createRoot(document.getElementById('root')!);
const query = new URLSearchParams(window.location.search);
const mission = query.get('mission');
const show = (page: ReactNode) => root.render(<>{page}<Settings /></>);

if (!query.has('qa') && isPhone(window.matchMedia('(pointer: coarse)').matches, window.screen.width, window.screen.height)) {
  void import('./phone/PhoneApp.tsx').then(({ default: PhoneApp }) => root.render(<PhoneApp />));
  // The earlier game stays reachable for its remaining missions and the QA harness.
} else if (query.has('legacy') || query.has('qa')) {
  void import('./App.tsx').then(({ default: App }) => root.render(<><App />{query.has('legacy') && <a className="gs-back gs-legacy" href="/">← New game</a>}</>));
} else if (mission === 'solar') {
  void import('./solar/SolarApp.tsx').then(({ default: SolarApp }) => show(<SolarApp open={query.get('world')} />));
} else if (mission === 'launch') {
  void import('./launch/LaunchApp.tsx').then(({ default: LaunchApp }) => show(<LaunchApp rocket={query.get('rocket')} />));
} else if (mission === 'hangar') {
  void import('./hangar/HangarApp.tsx').then(({ default: HangarApp }) => show(<HangarApp open={query.get('open')} />));
} else if (mission === 'dock' || mission === 'iss') {
  void import('./dock/DockApp.tsx').then(({ default: DockApp }) => show(<DockApp place={mission} />));
} else if (mission === 'dive') {
  void import('./dive/DiveApp.tsx').then(({ default: DiveApp }) => show(<DiveApp world={query.get('world')} />));
} else if (mission === 'moon' || mission === 'mars' || mission === 'free') {
  void import('./moon/MoonApp.tsx').then(({ default: MoonApp }) => show(<MoonApp mode={mission} world={query.get('world')} />));
} else {
  void import('./flight/FlightApp.tsx').then(({ default: FlightApp }) => show(<FlightApp />));
}
