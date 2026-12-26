import type { PhotoCamera } from './photo';

export function PhotoButton({ photo }: { photo: PhotoCamera }) {
  return <button className="af-quiet" onClick={photo.start}>Take a photo</button>;
}
/** All that is on the screen while the player looks for a picture. */
export function PhotoBar({ photo }: { photo: PhotoCamera }) {
  return (
    <section className="af-photo" aria-label="Photo">
      <p><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> move, <kbd>R</kbd> <kbd>F</kbd> up and down, drag to look, wheel to zoom</p>
      <button className="af-go" onClick={photo.shoot}>Save photo <kbd>Space</kbd></button>
      <button onClick={photo.stop}>Back <kbd>Esc</kbd></button>
      <p role="status">{photo.taken > 0 && `${photo.taken} saved to your downloads`}</p>
    </section>
  );
}
