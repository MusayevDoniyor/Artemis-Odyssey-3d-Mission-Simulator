/** The six Apollo landers. Their lower halves still stand where they came down. */
export type RelicId = 'apollo11' | 'apollo12' | 'apollo14' | 'apollo15' | 'apollo16' | 'apollo17';
export interface Relic {
  id: RelicId;
  x: number;
  z: number;
  /** Already looked at on this trip. */
  done: boolean;
}
export const RELICS: Record<RelicId, { craft: string; text: string }> = {
  apollo11: { craft: 'Eagle', text: 'The lower half of Eagle, July 1969. The upper half took Armstrong and Aldrin back to orbit.' },
  apollo12: { craft: 'Intrepid', text: 'Intrepid, November 1969. It came down so exactly that the crew walked to Surveyor 3, a robot that was already here.' },
  apollo14: { craft: 'Antares', text: 'Antares, February 1971. Alan Shepard hit two golf balls here.' },
  apollo15: { craft: 'Falcon', text: 'Falcon, July 1971. David Scott dropped a hammer and a feather here. They landed together.' },
  apollo16: { craft: 'Orion', text: 'Orion, April 1972. The crew expected old lava and found rock smashed by impacts instead.' },
  apollo17: { craft: 'Challenger', text: 'Challenger, December 1972. Harrison Schmitt, a geologist, found orange soil here. Nobody has stood on the Moon since.' },
};
