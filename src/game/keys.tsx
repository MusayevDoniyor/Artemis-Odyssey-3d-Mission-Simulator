import { jobOf, keyFor, keyName } from './keymap';
import { settings, useSettings } from './settings';

/** What a pressed key means after the player moved keys around: the code that key has at first. */
export const codeOf = (e: KeyboardEvent): string => jobOf(settings().keys, e.code);

/** 'W', '4' or ',' to the code of that key. */
const codeFor = (sign: string) => (sign === ',' ? 'Comma' : sign === '.' ? 'Period' : /\d/.test(sign) ? `Digit${sign}` : `Key${sign}`);

/** Puts the player's own keys into a text: "{G} gives it back". */
export const hint = (text: string): string => text.replace(/\{([A-Z\d])\}/g, (_, sign: string) => keyName(keyFor(settings().keys, codeFor(sign))));

/** Name of the key that does the job `of` has at first. */
export function KeyName({ of }: { of: string }) {
  return <>{keyName(keyFor(useSettings().keys, codeFor(of)))}</>;
}
export const Key = ({ of }: { of: string }) => <kbd>{of === 'Space' ? of : <KeyName of={of} />}</kbd>;
