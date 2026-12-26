import type { RelicId } from '../sim/world/relics';
import type { LossCause, Step } from '../sim/lunar/mission';
import type { ExLoss, ExStep, Kind } from '../sim/world/expedition';
import type { AlertKind, GoalId } from '../sim/world/surface';
import type { WorldId } from '../sim/world/worlds';

export interface Text {
  title: string;
  goal: string;
  /** Replaces the goal for engineers where their task differs. */
  engineerGoal?: string;
  /** What to press, per level. */
  cadet: string;
  engineer: string;
  why: string;
}

export const STEPS: Record<Exclude<Step, 'surface' | 'done'>, Text> = {
  undock: {
    title: 'Leave Orion', goal: 'Two of the crew climb into the lander. The other two stay in orbit.',
    cadet: 'Press SPACE to undock.', engineer: 'SPACE undocks.',
    why: 'Orion has no legs and too little fuel to land. A separate lander, sent ahead without crew, does that job.',
  },
  transfer: {
    title: 'Go down to low orbit', goal: 'Drift clear of Orion, then drop toward the Moon.',
    cadet: 'When you are clear, press SPACE to go down.', engineer: 'When you are clear, SPACE starts the transfer.',
    why: 'The lander spends about 730 m/s to get from Orion’s high orbit to one that skims 15 km above the ground.',
  },
  ignition: {
    title: 'Start braking', goal: 'You fly backwards at 1.7 km/s. The engines must fire 520 km before the site.',
    cadet: 'Press SPACE when the button turns orange.', engineer: 'Fire at the mark. Later than 20 seconds after it, the site is out of reach.',
    why: 'The Moon has no air, so parachutes and wings do nothing. Every bit of orbital speed must be cancelled by engines.',
  },
  braking: {
    title: 'Braking', goal: 'The computer steers. Watch the speed fall and Mons Mouton come closer.',
    cadet: 'The computer flies this part.', engineer: 'You take over at 300 m.',
    why: 'Ten minutes of thrust use up half of the propellant. The craft pitches upright as gravity replaces speed as the main thing to fight.',
  },
  approach: {
    title: 'Land on flat ground', goal: 'Red stripes are too steep. The ring shows where you will land.',
    engineerGoal: 'Red stripes are too steep. The ring shows where you stop if you let go.',
    cadet: 'Press SPACE to find a flat spot, or move the ring yourself with {W} {A} {S} {D}.',
    engineer: '{W} {A} {S} {D} move the craft; let go and it stops in the ring. {R} slower, {F} faster descent. {G} gives it to the computer. Touch down under [down] m/s, drifting under [drift] m/s.',
    why: 'On a slope over 12° a tall lander tips over. Tilting moves you sideways, and the speed stays until you tilt back: nothing slows you down here.',
  },
  liftoff: {
    title: 'Leave the Moon', goal: 'Orion passes overhead. The samples are aboard.',
    cadet: 'Press SPACE to lift off.', engineer: 'SPACE lights the engines.',
    why: 'Reaching orbit takes about 1.8 km/s here. From Earth it takes over 9.',
  },
  ascent: {
    title: 'Climb to orbit', goal: 'The computer steers toward an orbit 100 km high.',
    cadet: 'The computer flies this part.', engineer: 'The computer flies this part.',
    why: 'The craft tips over soon after liftoff. Orbit is about going sideways fast, not about going up.',
  },
  docking: {
    title: 'Dock with Orion', goal: 'Closing the last metres.', cadet: 'Nothing to press. The computers line up the ports.', engineer: 'The computers line up the ports.',
    why: 'Both craft move at the same speed around the Moon, so they meet at walking pace.',
  },
};

type ExText = Record<Exclude<ExStep, 'surface' | 'done'>, Text>;
const NONE: Text = { title: '', goal: '', cadet: '', engineer: '', why: '' };

/** Steps of the Mars landing and of free flight. */
export const EX_STEPS: Record<Kind, ExText> = {
  mars: {
    orbit: {
      title: 'Arrive at Mars', goal: 'Perseverance has flown for seven months. It is folded inside this capsule.',
      cadet: 'Press SPACE to enter the air.', engineer: 'SPACE starts the entry.',
      why: 'A radio signal needs minutes to reach Earth, longer than the whole landing takes. The craft must do everything alone.',
    },
    entry: {
      title: 'Ride the heat shield', goal: 'Thin air turns 5.4 km/s into heat. Wait until the speed is low enough for the parachute.',
      cadet: 'The computer opens the parachute. Watch the Mach number fall.', engineer: 'Open the parachute below Mach [mach]. Faster than that, it tears.',
      why: 'Mars has about 1% of Earth’s air: enough to burn a craft up, too little to stop one with a parachute alone.',
    },
    chute: {
      title: 'Under the parachute', goal: 'The canopy is 21.5 metres wide. It slows you to about 80 m/s and no further.',
      cadet: 'The computer lights the rockets at 2.1 km.', engineer: 'Press SPACE near 2.1 km to drop the parachute and light the rockets.',
      why: 'On Earth this parachute would land you softly. In air this thin you would still hit the ground at the speed of a racing car.',
    },
    braking: {
      title: 'Powered flight', goal: 'Eight engines slow the fall. A camera matches the ground with a map.',
      cadet: 'The computer flies this part.', engineer: 'You take over at 90 m.',
      why: 'Terrain matching was new on this mission. Without it Jezero, with its cliffs and boulders, was judged too dangerous.',
    },
    approach: {
      title: 'Lower the rover', goal: 'Red stripes are too steep. The rover hangs on cords below the rockets.',
      cadet: 'Press SPACE to find a flat spot, or move the ring yourself with {W} {A} {S} {D}.',
      engineer: '{W} {A} {S} {D} move the craft; let go and it stops in the ring. {R} slower, {F} faster descent. {G} gives it to the computer. Touch down under [down] m/s, drifting under [drift] m/s.',
      why: 'The rockets stay high so that they do not blow stones onto the rover. That is why it comes down on cords.',
    },
    aboard: NONE,
    climb: NONE,
  },
  free: {
    orbit: {
      title: 'In orbit', goal: 'Your landing place is below. The ground is built from measured heights.',
      cadet: 'Press SPACE to go down.', engineer: 'SPACE starts the descent.',
      why: 'The ship is invented: its engines fit every world and its tanks never run dry. Gravity, air and the shape of the land are real.',
    },
    entry: NONE,
    chute: NONE,
    braking: {
      title: 'Going down', goal: 'The computer steers to a point just short of your place.',
      cadet: 'The computer flies this part.', engineer: 'You take over at 300 m.',
      why: 'Without air only engines can stop a craft. Where there is air, it does part of the work.',
    },
    approach: {
      title: 'Choose where to land', goal: 'Red stripes are too steep. The ring shows where you will land.',
      engineerGoal: 'Red stripes are too steep. The ring shows where you stop if you let go.',
      cadet: 'Press SPACE to find a flat spot, or move the ring yourself with {W} {A} {S} {D}.',
      engineer: '{W} {A} {S} {D} move the craft; let go and it stops in the ring. {R} slower, {F} faster descent. {G} gives it to the computer. Touch down under [down] m/s, drifting under [drift] m/s.',
      why: 'The weaker the gravity, the less sideways push a tilt gives. Small worlds take patience.',
    },
    aboard: {
      title: 'On the ground', goal: 'Fly to another spot, or leave for another world.',
      cadet: 'SPACE takes off, {L} leaves, {E} goes outside.', engineer: 'SPACE takes off, {L} leaves, {E} goes outside.',
      why: 'Low gravity makes leaving cheap. From Ceres a good jump lasts many seconds; from Venus no real rocket has ever left.',
    },
    climb: { title: 'Leaving', goal: 'Back to the map.', cadet: '', engineer: '', why: 'Escape speed is 11.2 km/s from Earth, 2.4 from the Moon and 0.5 from Ceres.' },
  },
};
export const FLYING: Text = {
  title: 'Fly anywhere', goal: 'You hover above the ground. Find a place you like.',
  cadet: '{W} {A} {S} {D} fly, {R} and {F} change height. SPACE lands.', engineer: '{W} {A} {S} {D} tilt, {R} climbs, {F} sinks. SPACE hands you the landing.',
  why: 'Hovering costs fuel every second, which is why real landers never do this for long.',
};
/** Free flight, steering the walking robot. */
export const REMOTE: Text = {
  title: 'Walking robot', goal: 'Three finds lie around the ship. More bars on the scanner mean closer.',
  cadet: '{W} {A} {S} {D} drive. {4} locks the wheels and walks, {C} changes the height.', engineer: '{W} {A} {S} {D} drive. {4} locks the wheels and walks, {C} changes the height.',
  why: 'NASA tested a robot like this, ATHLETE, on Earth. Its wheels can be small, because in soft or steep ground it locks them and walks. It has never flown, so its trip to this world is invented.',
};
export const ROAMING: Text = {
  title: 'Explore', goal: 'Three finds lie around the ship. More bars on the scanner mean closer. Or go wherever you like.',
  cadet: '{W} {A} {S} {D} move, {J} jumps. SPACE does what the button says.', engineer: '{W} {A} {S} {D} move, {J} jumps. SPACE does what the button says.',
  why: 'Your suit weighs the same everywhere in kilograms, but how hard it presses on your shoulders depends on the world.',
};

export const TASKS: Record<GoalId, { title: string; goal: string; verb: string; name: string; why: string }> = {
  rock: {
    title: 'Collect a rock', goal: 'Walk to the boulder and take a sample.', verb: 'Take the sample', name: 'Boulder',
    why: 'Rocks at the south pole may come from the Moon’s oldest crust. Apollo never brought any back from here.',
  },
  earth: {
    title: 'Photograph Earth', goal: 'Find a spot where no hill hides it, then turn to it.', verb: 'Take the photo', name: 'Viewpoint',
    why: 'Earth barely moves in this sky. It stays near the horizon, upside down for anyone used to seeing it from the north.',
  },
  rover: {
    title: 'Get on the rover', goal: 'It came down ahead of you. The rest of the work is too far to walk.', verb: 'Drive', name: 'Rover',
    why: 'The first Apollo crews stayed within a kilometre of their lander. With a car, the last ones went more than seven.',
  },
  power: {
    title: 'Set up solar panels', goal: 'Drive to the sunlit ridge and unfold them.', verb: 'Unfold the panels', name: 'Sunlit ridge',
    why: 'Near the pole the Sun circles along the horizon, so panels stand upright. High ground stays lit for most of the year.',
  },
  core: {
    title: 'Drill for ice', goal: 'Drive into the shadow and drill one metre down.', verb: 'Start the drill', name: 'Shadowed crater',
    why: 'Where the Sun never shines it stays colder than −170 °C. Water that arrived with comets could still be there.',
  },
  soil: {
    title: 'Fill the shield bags', goal: 'Collect loose soil on open ground.', verb: 'Fill the bags', name: 'Soil field',
    why: 'Nothing here stops radiation. A metre or two of soil over a shelter does.',
  },
  scan: {
    title: 'Scan the dark ground', goal: 'Drive to the second shadow and count neutrons.', verb: 'Start the scan', name: 'Dark crater',
    why: 'Hydrogen slows neutrons down. Where fewer fast ones come out of the ground, there is probably water below.',
  },
  board: {
    title: 'Back to the lander', goal: 'Your oxygen is for the way back too.', verb: 'Climb aboard', name: 'Lander',
    why: 'Footprints stay for millions of years. There is no wind or rain to remove them, only tiny meteorites.',
  },
  floor: {
    title: 'Look at the crater floor', goal: 'Drive to the flat rock and grind off its dusty skin.', verb: 'Grind the rock', name: 'Floor rock',
    why: 'The floor of Jezero turned out to be old lava, changed later by water. Such rocks can be dated.',
  },
  dunes: {
    title: 'Study the sand', goal: 'Drive to the ripples and photograph the grains.', verb: 'Photograph the sand', name: 'Sand ripples',
    why: 'Soft sand ended the Spirit rover’s journey in 2009. Drivers on Earth now check every patch.',
  },
  clay: {
    title: 'Drill into clay', goal: 'Drive to the pale layer and take a core.', verb: 'Start the drill', name: 'Clay layer',
    why: 'A river once ran into a lake here. Mud from its delta is the best place to look for traces of old life.',
  },
  cache: {
    title: 'Leave the samples', goal: 'Drive to open ground and set the tubes down.', verb: 'Set down the tubes', name: 'Depot',
    why: 'Perseverance left ten tubes at Three Forks as a reserve. No mission to bring them home has been approved yet.',
  },
};

/** What a storm asks. The first answer is the one Mission Control would give. */
export const ALERTS: Record<AlertKind, { title: string; text: string; choices: string[]; answers: string[] }> = {
  flare: {
    title: 'Solar flare', text: 'The Sun has thrown out a cloud of fast protons. The worst part arrives in 20 minutes and lasts for hours.',
    choices: ['Shelter behind the soil bags and fuel tanks', 'Lie down under a spare suit', 'Keep working outside'],
    answers: ['Good. Hydrogen-rich fuel and thick soil stop most of the protons.', 'Cloth stops almost nothing. The dose is high.', 'The dose is close to a lifetime limit.'],
  },
  dust: {
    title: 'Dust storm', text: 'A wall of dust is coming. The light will fade for hours. Perseverance runs on plutonium, not on sunlight.',
    choices: ['Park and measure the storm', 'Drive on half blind', 'Switch off the heaters to save power'],
    answers: ['Good. The weather station records the wind and dust as it passes.', 'The cameras see little. The rover slides twice.', 'The nuclear battery had power to spare. The joints froze stiff.'],
  },
};

export interface Site {
  name: string;
  lat: number;
  lon: number;
  text: string;
  relic?: RelicId;
}
/** Worlds with ground to land on: what to expect there and where to go. Longitudes are east, −180 to 180. */
export const ATLAS: Record<WorldId, { line: string; sky: string; places: Site[] }> = {
  moon: {
    line: 'Four days away, and the only other world people have walked on.', sky: '120 °C by day, −130 °C by night. No air.',
    places: [
      { name: 'Apollo 11', lat: 0.674, lon: 23.473, text: 'Sea of Tranquility, 20 July 1969', relic: 'apollo11' },
      { name: 'Apollo 12', lat: -3.012, lon: -23.422, text: 'Ocean of Storms, beside Surveyor 3', relic: 'apollo12' },
      { name: 'Apollo 14', lat: -3.645, lon: -17.471, text: 'Hills of Fra Mauro', relic: 'apollo14' },
      { name: 'Apollo 15', lat: 26.132, lon: 3.634, text: 'Hadley Rille, where the first lunar car drove', relic: 'apollo15' },
      { name: 'Apollo 16', lat: -8.973, lon: 15.5, text: 'Highlands of Descartes', relic: 'apollo16' },
      { name: 'Apollo 17', lat: 20.191, lon: 30.772, text: 'Valley of Taurus-Littrow, the last visit', relic: 'apollo17' },
      { name: 'Tycho', lat: -43.3, lon: -10.5, text: 'Young crater, 85 km wide, 4.7 km deep' },
      { name: 'Copernicus', lat: 9.6, lon: -20.6, text: 'Crater with terraced walls' },
    ],
  },
  mars: {
    line: 'Rust, thin air and dry rivers.', sky: 'About −60 °C on average. Pressure below 1% of Earth’s.',
    places: [
      { name: 'Olympus Mons', lat: 18.2, lon: -133.2, text: 'Volcano 22 km high, near the summit' },
      { name: 'Valles Marineris', lat: -13.5, lon: -58, text: 'Canyon floor, up to 7 km deep' },
      { name: 'Gale crater', lat: -4.6, lon: 137.4, text: 'Curiosity has driven here since 2012' },
      { name: 'Hellas', lat: -41.2, lon: 67.9, text: 'The lowest plain on Mars' },
    ],
  },
  mercury: {
    line: 'Closest to the Sun, and the hardest to reach of the inner planets.', sky: '430 °C by day, −180 °C by night. No air.',
    places: [
      { name: 'Caloris', lat: 31.5, lon: 162.7, text: 'Impact basin 1,550 km wide' },
      { name: 'Rembrandt', lat: -33, lon: 88, text: 'Basin crossed by a long cliff' },
      { name: 'North plains', lat: 70, lon: 40, text: 'Old lava, smooth and wide' },
    ],
  },
  venus: {
    line: 'An oven under clouds of acid. You stay inside the ship.', sky: '465 °C. Pressure like 900 m under water.',
    places: [
      { name: 'Venera 13', lat: -7.5, lon: -57, text: 'Worked here for 127 minutes in 1982' },
      { name: 'Maxwell Montes', lat: 65.2, lon: 3.3, text: 'Highest mountains, 11 km' },
      { name: 'Maat Mons', lat: 0.5, lon: -165.4, text: 'Volcano, perhaps still active' },
    ],
  },
  ceres: {
    line: 'The largest body of the asteroid belt: clay, salt and ice.', sky: 'About −105 °C. You weigh 3% of your weight.',
    places: [
      { name: 'Occator', lat: 19.8, lon: -120.7, text: 'Bright salt left by brine' },
      { name: 'Ahuna Mons', lat: -10.5, lon: -43.8, text: 'Ice volcano 4 km high' },
    ],
  },
  pluto: {
    line: 'Nitrogen glaciers at the edge of the map.', sky: 'About −230 °C. The dark south was in winter night when New Horizons flew past in 2015.',
    places: [
      { name: 'Sputnik Planitia', lat: 25, lon: 175, text: 'Flat plain of frozen nitrogen' },
      { name: 'Tenzing Montes', lat: -16, lon: 176, text: 'Mountains of water ice' },
    ],
  },
};

export const LOSSES: Record<LossCause, { title: string; text: string; next: string }> = {
  missed: { title: 'The site is behind you', text: 'You passed the last point where braking could still end at Mons Mouton. The crew is safe and returns to Orion.', next: 'Fire when the countdown reaches zero.' },
  crash: { title: 'Too fast', text: 'The legs can take [down] m/s straight down. This was more.', next: 'Slow down earlier. Below 30 m, stay under [soft] m/s.' },
  tipped: { title: 'The lander tipped over', text: 'The slope or the sideways speed was too much for the legs.', next: 'Look for ground without red stripes and stop drifting before you touch down.' },
  stranded: { title: 'No fuel to go home', text: 'You landed, but hovering used the propellant for the way back to Orion.', next: 'Choose a spot early. The fuel bar shows how much you can spend.' },
  empty: { title: 'Out of fuel', text: 'The tanks ran dry above the ground.', next: 'Pick a spot early and go straight to it.' },
};

export const EX_LOSSES: Record<ExLoss, { title: string; text: string; next: string }> = {
  crash: { title: 'Too fast', text: 'The craft hit the ground harder than its legs can take: [down] m/s straight down.', next: 'Slow down earlier. Below 30 m, stay under [soft] m/s.' },
  tipped: { title: 'It tipped over', text: 'The slope or the sideways speed was too much.', next: 'Look for ground without red stripes and stop drifting before you touch down.' },
  relic: { title: 'You hit the old lander', text: 'The legs came down on a lander that had stood there since the days of Apollo.', next: 'Keep the ring at least 25 m away from it. SPACE finds a free spot.' },
  empty: { title: 'Out of fuel', text: 'The tanks ran dry above the ground.', next: 'Pick a spot early and go straight to it.' },
  torn: { title: 'The parachute tore', text: 'It opened above Mach [mach]. The air hit it like a wall.', next: 'Wait until the Mach number is below [mach], then open it.' },
};
