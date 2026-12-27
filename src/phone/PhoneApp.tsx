import { useState, type CSSProperties } from 'react';
import './phone.css';

/** Pull of gravity compared with the ground on Earth. */
const WORLDS: Array<[string, number]> = [['Moon', 0.165], ['Mars', 0.38], ['Venus', 0.905], ['Pluto', 0.063], ['Ceres', 0.029], ['Jupiter’s cloud tops', 2.53]];

/** Shown in place of the game, which needs a keyboard and a strong graphics card. */
export default function PhoneApp() {
  const [note, setNote] = useState('');
  const [mass, setMass] = useState(60);
  const send = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) return await navigator.share({ title: 'Artemis Odyssey', url });
      await navigator.clipboard.writeText(url);
      setNote('Link copied. Open it on your computer.');
    } catch (e) {
      // Closing the share sheet is not a failure.
      if ((e as Error).name !== 'AbortError') setNote(`Open ${window.location.host} on your computer.`);
    }
  };
  return (
    <div className="ph-page"><main className="ph">
      <img className="ph-top" src="/assets/posters/home.webp" alt="The SLS rocket on its launch pad" />
      <h1>Artemis Odyssey</h1>
      <p className="ph-lead">You fly this one with a keyboard, so it runs on a computer, not on a phone.</p>
      <button className="ph-send" onClick={send}>Send the link to my computer</button>
      <p role="status">{note}</p>
      <section>
        <h2>What would you weigh out there?</h2>
        <label>On Earth <output>{mass} kg</output><input type="range" min="20" max="150" value={mass} aria-label="Your weight on Earth in kilograms" onChange={(e) => setMass(Number(e.target.value))} /></label>
        <dl>{WORLDS.map(([name, g]) => <div key={name} style={{ '--pull': `${(g / 2.53) * 100}%` } as CSSProperties}><dt>{name}</dt><dd>{(mass * g).toFixed(mass * g < 10 ? 1 : 0)} kg</dd></div>)}</dl>
        <p>A bathroom scale would show this. You stay the same, the pull changes.</p>
      </section>
      <section>
        <h2>Waiting on the computer</h2>
        <figure><img src="/assets/posters/moon.webp" alt="The Moon’s surface" loading="lazy" /><figcaption>Land near the south pole of the Moon, walk and drive</figcaption></figure>
        <figure><img src="/assets/posters/mars.webp" alt="The surface of Mars" loading="lazy" /><figcaption>Drill into Mars with Perseverance</figcaption></figure>
      </section>
      <p className="ph-note">An independent project, not made or endorsed by NASA.</p>
    </main></div>
  );
}
