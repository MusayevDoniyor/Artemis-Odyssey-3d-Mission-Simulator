import type { LossCause, Step } from '../sim/artemis2/mission';

export interface StepText {
  title: string;
  /** What to achieve. */
  goal: string;
  /** Cadet only: how. */
  how: string;
  /** The physics behind it. */
  why: string;
}

export const STEP_ORDER: Step[] = [
  'liftoff', 'boosters', 'insertion', 'raisePerigee', 'raiseApogee', 'dropStage', 'tli', 'outbound', 'storm', 'flyby', 'return',
  'dropModule', 'entry', 'chutes',
];

export const STEPS: Record<Step, StepText> = {
  liftoff: {
    title: 'Climb out',
    goal: 'Tip the rocket slowly toward the horizon while the air is still thick.',
    how: 'The autopilot steers. Want to fly? Press {A} or {D} and follow the orange mark. {G} gives it back.',
    why: 'Going up is easy. Staying up needs about 7.8 km/s sideways. Turn too fast in thick air and the side load breaks the rocket.',
  },
  boosters: {
    title: 'Drop the boosters',
    goal: 'Release the two solid boosters once they burn out, at about 2:06.',
    how: 'Press SPACE when the button turns orange. Too early and they still push into the core.',
    why: 'Empty boosters weigh 196 tonnes. Every tonne you stop carrying becomes speed.',
  },
  insertion: {
    title: 'Reach orbit',
    goal: 'Build sideways speed, then cut the engines at an apogee near 2,200 km.',
    how: 'The autopilot steers. Press SPACE the moment the button turns orange.',
    why: 'In the last seconds apogee rises by tens of kilometres every second, so the moment of cutoff sets the orbit.',
  },
  raisePerigee: {
    title: 'Raise the low point',
    goal: 'Your orbit dips into the air on one side. One small push at the top fixes it.',
    how: 'Press SPACE for the plan, SPACE to fly there and SPACE to fire. The engine stops by itself.',
    why: 'A burn changes the opposite side of the orbit most. To lift the low point, push at the high point.',
  },
  raiseApogee: {
    title: 'Stretch the orbit',
    goal: 'Raise apogee to about 70,000 km and spend a day checking Orion.',
    how: 'Same again: SPACE each time the button is orange. The orbit on the map grows as you burn.',
    why: 'At perigee you move fastest, and the same push adds the most energy there. This is the Oberth effect.',
  },
  dropStage: {
    title: 'Leave the upper stage',
    goal: 'Its job is done. Orion flies on its own engine from here.',
    how: 'Press SPACE to separate.',
    why: 'Orion’s engine is four times weaker than the upper stage. Pushing an empty stage would waste fuel you need to come home.',
  },
  tli: {
    title: 'Leave for the Moon',
    goal: 'One burn sends you to where the Moon will be in three days.',
    how: 'Get the plan and look at the map: out, around the Moon, and home. Then fly it.',
    why: 'You aim at the place where the Moon will be in three days. Its gravity then bends the path back home. That is a free return.',
  },
  outbound: {
    title: 'Coast to the Moon',
    goal: 'The engine is off. You coast for three days, and Earth’s gravity slows you down.',
    how: 'A check mark on the Moon pass means you are on course. Fly on.',
    why: 'Early trims are cheap. One metre per second now moves the Moon pass by hundreds of kilometres.',
  },
  storm: {
    title: 'Solar storm',
    goal: 'Protons from the Sun are coming. The shelter takes 30 minutes to build and locks the engines.',
    how: 'Build the shelter with the orange button, then fly on until the storm ends.',
    why: 'Outside Earth’s magnetic field only mass stops protons. The crew stack supplies around themselves and cut the dose by about 70%.',
  },
  flyby: {
    title: 'Swing around the Moon',
    goal: 'You will fly past it, not land. The Moon’s gravity turns you toward home.',
    how: 'Fly to the closest point, then drag to look around.',
    why: 'You do not brake here. The Moon swings your path like a string swings a ball.',
  },
  return: {
    title: 'Aim for home',
    goal: 'A small push now decides how you meet the air in six days.',
    how: 'Get the plan, burn, then fly home. The return perigee needs its check mark.',
    why: 'The corridor is 22 km wide, seen from 400,000 km. Too low means crushing load. Too high and you skip back into space.',
  },
  dropModule: {
    title: 'Expose the heat shield',
    goal: 'Release the service module before you meet the air.',
    how: 'Press SPACE to separate.',
    why: 'The heat shield is under the service module. Enter with it attached and the shield never faces the flow.',
  },
  entry: {
    title: 'Fly the entry',
    goal: 'Use lift to land near the ship and keep the load under [entry] g.',
    how: 'The autopilot steers. {A} or {D} takes over, {G} gives it back. Lift up carries you farther, lift down pulls you in.',
    why: 'The capsule flies slightly tilted, so it makes lift. Rolling it points that lift up or down. It is your only steering.',
  },
  chutes: {
    title: 'Parachutes',
    goal: 'Drogues below 7.6 km, mains below 2.9 km.',
    how: 'Press SPACE each time the button turns orange.',
    why: 'Air drag grows with speed squared. Open the big canopies too fast and they tear.',
  },
};

export const LOSSES: Record<LossCause, { title: string; text: string; next: string }> = {
  aero: { title: 'The rocket broke up', text: 'Its nose pointed too far from the direction of flight while air pressure was high.', next: 'Turn gently, and let the nose follow the flight path until 60 km.' },
  overG: { title: 'Too much load', text: 'The crew and structure took more than their limit for several seconds.', next: 'In ascent, throttle back as the tanks empty. In entry, turn lift up before the load peaks, or aim for a slightly higher return perigee.' },
  impact: { title: 'Hit the surface', text: 'The vehicle reached the ground too fast.', next: 'In ascent, stay steeper for longer. In descent, open the mains below 2.9 km.' },
  srbRecontact: { title: 'The boosters hit the core', text: 'They were released while still producing thrust.', next: 'Wait until about 2:06, when booster thrust has died away.' },
  suborbital: { title: 'Not enough speed for orbit', text: 'The engines stopped while the path still fell back into the air.', next: 'Fly flatter after booster separation and cut off only when apogee is near 2,200 km.' },
  burnup: { title: 'The capsule burned', text: 'Heating went past what the vehicle can survive.', next: 'Aim for a return perigee between 42 and 64 km.' },
  skipOut: { title: 'Skipped off the atmosphere', text: 'The entry was too shallow. Orion bounced back to space with no fuel to try again.', next: 'Aim lower, and turn lift down once the load passes 2 g.' },
  noChute: { title: 'No parachutes', text: 'The capsule hit the water at full falling speed.', next: 'Press SPACE below 7.6 km for the drogues and again below 2.9 km for the mains.' },
  chuteTorn: { title: 'The parachutes tore', text: 'They opened while the capsule was too fast.', next: 'Drogues below 7.6 km. Mains only after the drogues have slowed you under [chutes] m/s.' },
  moonImpact: { title: 'Hit the Moon', text: 'The path met the surface instead of passing behind it.', next: 'Change the departure burn by a few metres per second and watch the Moon pass on the map.' },
  earlyEntry: { title: 'Fell back too soon', text: 'The low point of the orbit was inside the atmosphere.', next: 'Raise perigee above 150 km at your first apogee.' },
  consumables: { title: 'Out of air and water', text: 'The flight went past 16 days. Orion carries less than that for four people.', next: 'Leave on a path that returns by itself in about ten days.' },
  lostInSpace: { title: 'Lost to deep space', text: 'The Moon threw the spacecraft away from Earth.', next: 'Use less departure speed, or pass farther from the Moon.' },
  moduleAttached: { title: 'The heat shield was covered', text: 'The service module was still attached when heating began.', next: 'Release it when the final approach starts.' },
};
