import { createRoot } from 'react-dom/client';
import './index.css';

const root = createRoot(document.getElementById('root')!);
const query = new URLSearchParams(window.location.search);
const mission = query.get('mission');

// The earlier game stays reachable for its remaining missions and the QA harness.
if (query.has('legacy') || query.has('qa')) {
  void import('./App.tsx').then(({ default: App }) => root.render(<App />));
} else if (mission === 'solar') {
  void import('./solar/SolarApp.tsx').then(({ default: SolarApp }) => root.render(<SolarApp open={query.get('world')} />));
} else if (mission === 'launch') {
  void import('./launch/LaunchApp.tsx').then(({ default: LaunchApp }) => root.render(<LaunchApp rocket={query.get('rocket')} />));
} else if (mission === 'hangar') {
  void import('./hangar/HangarApp.tsx').then(({ default: HangarApp }) => root.render(<HangarApp open={query.get('open')} />));
} else if (mission === 'dock') {
  void import('./dock/DockApp.tsx').then(({ default: DockApp }) => root.render(<DockApp />));
} else if (mission === 'dive') {
  void import('./dive/DiveApp.tsx').then(({ default: DiveApp }) => root.render(<DiveApp world={query.get('world')} />));
} else if (mission === 'moon' || mission === 'mars' || mission === 'free') {
  void import('./moon/MoonApp.tsx').then(({ default: MoonApp }) => root.render(<MoonApp mode={mission} world={query.get('world')} />));
} else {
  void import('./flight/FlightApp.tsx').then(({ default: FlightApp }) => root.render(<FlightApp />));
}
