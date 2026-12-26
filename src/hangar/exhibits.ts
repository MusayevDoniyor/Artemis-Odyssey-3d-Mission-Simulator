import * as THREE from 'three';
import { buildServiceModule, loadCrewModule, type Mats } from '../flight/craft';
import { buildProbe } from '../dive/probe';
import { getSharedGLTFLoader } from '../flight/loader';
import { loadApollo } from '../moon/apollo';
import { buildLander } from '../moon/lander';
import { buildCrewRover, buildStrider, splitWheels } from '../moon/rovers';
import { dressSuit, suitMesh } from '../moon/suit';
import { flatGround } from '../sim/lunar/ground';
import { CREW_ROVER, parkRover, STRIDER } from '../sim/world/rover';
import { burnTime, type RocketSpec, type Stage } from '../sim/rocket/spec';
import { loadLivery, type Livery } from './livery';
import { buildRocket } from './rocket';

/** Metres each piece moves when the model is fully apart: up, away from the middle line, and forward (+x) . */
export interface Away {
  up?: number;
  out?: number;
  x?: number;
  z?: number;
}
export interface Info {
  name: string;
  text: string;
  facts?: Array<[string, string]>;
  /** Question whose answer is this part. */
  ask?: string;
  away: Away;
}
export interface Part extends Info {
  id: string;
  objects: THREE.Object3D[];
}
export interface Exhibit {
  root: THREE.Object3D;
  parts: Part[];
  /** Stands apart in columns, side by side across the picture. */
  columns?: boolean;
  /** Wide and flat, so it is first seen from above. */
  above?: boolean;
}
const n = (v: number, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d });
const tonnes = (kg: number) => `${n(kg / 1000, kg < 10_000 ? 1 : 0)} t`;

/** Gathers the pieces a builder has labelled, in the order of the given texts. */
function gather(root: THREE.Object3D, info: Record<string, Info>): Part[] {
  const found = new Map<string, THREE.Object3D[]>();
  root.traverse((o) => {
    const id = o.userData.part as string | undefined;
    if (id) found.set(id, [...(found.get(id) ?? []), o]);
  });
  return Object.entries(info).filter(([id]) => found.has(id)).map(([id, i]) => ({ ...i, id, objects: found.get(id)! }));
}

// ------------------------------------------------------------ rockets

const FUELS = {
  kerosene: ['Kerosene', 'Refined kerosene, much like jet fuel. It is dense, so the tank stays small.'],
  hydrogen: ['Liquid hydrogen', 'Hydrogen at 253 degrees below zero. It gives the most push per kilogram, but it is so light that its tank is huge.'],
  methane: ['Liquid methane', 'Natural gas, chilled until it is liquid. It burns clean, which helps engines fly again.'],
  solid: ['Solid propellant', 'A rubbery mix of fuel and oxidiser. Once lit, it cannot be switched off.'],
} as const;

const FINS = 'They fold out on the way back and steer the falling stage through the air.';

export function rocketInfo(spec: RocketSpec): Record<string, Info> {
  const info: Record<string, Info> = {};
  const big = spec.stages[0].d;
  // Every stage gets its own column, set down on the floor, so that the pieces stay large in the picture.
  const wide = Math.max(spec.stages[0].h * 0.62, big * 2.4);
  let base = 0;
  let up = 0;
  let step = 0;
  let col = 0;
  const stage = (s: Stage, i: number) => {
    col = (i - spec.stages.length / 2) * wide;
    up = -base;
    base += s.h;
    step = Math.max(s.d * 0.55, 1.5);
    const put = (id: string, i2: Omit<Info, 'away'>, away: Away = {}) => {
      info[`s${i}-${id}`] = { ...i2, away: { up, x: col, ...away } };
      up += step;
    };
    put('engines', {
      name: s.engines === 1 ? 'Engine' : `${s.engines} engines`,
      text: `Fuel and oxygen burn here and rush out of the bell. ${s.sea ? 'The bells are short, because air pressure would tear a long jet apart near the ground.' : 'In empty space the gas can spread, so the bell is wide.'}`,
      facts: [['Belongs to', s.name], ['Push in space', `${n(s.thrust / 1000)} kN`], ['Exhaust speed', `${n(s.isp * 9.80665)} m/s`], ['Lowest throttle', `${n(s.low * 100)}%`]],
      ask: i === 0 && !spec.straps ? 'Which part pushes the rocket off the ground?' : undefined,
    });
    put('frame', { name: 'Thrust frame', text: 'All the push goes through this ring into the tanks above. It is the strongest piece of the stage.', ask: i === 0 ? 'Which part passes the push of the engines to the tanks?' : undefined });
    put('fuel', { name: 'Fuel tank', text: FUELS[s.fuel][1], facts: [['Fuel', FUELS[s.fuel][0]], ['Propellant in the stage', tonnes(s.prop)], ['Stage when empty', tonnes(s.dry)]], ask: i === 0 ? 'Which tank holds what burns?' : undefined });
    put('middle', { name: 'Between the tanks', text: 'Keeps the two liquids apart. Wires, valves and flight computers sit in here.' });
    put('oxygen', { name: 'Oxygen tank', text: 'There is no air in space, so a rocket brings its own oxygen, chilled to 183 degrees below zero.', ask: i === 0 ? 'Which tank holds what a jet plane takes from the air for free?' : undefined });
    put('join', { name: 'Interstage', text: 'Joins two stages and covers the next engine. It stays with the empty stage when they part.', ask: i === 0 ? 'Which part covers the engine of the next stage?' : undefined });
    const near = up - step;
    const deco = (id: string, name: string, text: string, away: Away, ask?: string) => { info[`s${i}-${id}`] = { name, text, ask, away }; };
    if (i === 0) {
      const [fins, why] = spec.id === 'saturn' ? ['Fins', 'They slow the turn if an engine fails, which gives the crew time to escape.']
        : spec.id === 'glenn' ? ['Steering fins', 'Four fins near the top turn to steer the falling stage through the air.']
        : ['Grid fins', FINS];
      deco('fins', fins, why, { up: spec.id === 'saturn' ? 0 : near, x: col, out: big * 0.5 }, 'Which part steers in the air?');
      deco('strakes', 'Strakes', 'Two long wings near the foot give the stage lift, so it glides on the way back.', { x: col, out: big * 0.8 }, 'Which part gives the falling stage lift?');
      deco('legs', 'Landing legs', `${spec.id === 'glenn' ? 'Six' : 'Four'} legs open seconds before touchdown, so the stage can fly again.`, { x: col, out: big * 0.8 }, 'Which part lets the stage stand after it comes back?');
    } else {
      deco('tiles', 'Heat tiles', 'Thousands of ceramic tiles protect the side that meets the air on the way home.', { up: near - step * 2, x: col + big * 0.7 }, 'Which part takes the heat on the way home?');
      deco('flaps', 'Rear flaps', 'They hold the ship steady while it falls belly first.', { up: near - step * 2, x: col, out: big * 0.5 });
    }
  };
  spec.stages.forEach(stage);
  const load = spec.load;
  col = (spec.stages.length / 2) * wide;
  up = -base;
  step = Math.max(load.d * 0.55, 1.5);
  const cap = (id: string, i: Omit<Info, 'away'>, away: Away = {}) => {
    info[id] = { ...i, away: { up, x: col, ...away } };
    up += step;
  };
  cap('adapter', { name: 'Adapter', text: 'A cone that carries the load of the spacecraft down to the rocket.' });
  cap('satellite', { name: load.name, text: 'The reason for the whole flight. Everything below exists to move this small piece.', facts: [['Mass', tonnes(load.mass)]], ask: 'Which part stays in orbit and does the work?' });
  cap('lunar', { name: 'Lunar lander', text: 'Folded under the main ship. Only its top half came back up from the Moon.' }, { x: col - load.d * 0.8 });
  cap('trunk', { name: 'Trunk', text: 'Carries solar cells on one side and cargo inside. It is dropped before the way home.' });
  cap('service', { name: 'Service module', text: 'Holds the engine, power, air and water for the trip.' });
  cap('shield', { name: 'Heat shield', text: 'It chars and wears away on purpose, and takes the heat with it.', ask: 'Which part takes the heat on the way home?' });
  cap('capsule', { name: 'Crew capsule', text: 'The only part that comes back to Earth with people in it.', facts: [['Whole spacecraft', tonnes(load.mass)]], ask: 'Where does the crew sit?' });
  cap('nose', { name: 'Nose and cargo bay', text: 'Cargo rides in here. The two small flaps help steer the fall.', facts: [['Cargo', tonnes(load.mass)]] });
  cap('fairing', { name: 'Fairing', text: 'Two shells protect the satellite from the wind. They fall away above 110 km, where there is almost no air.', ask: 'Which part protects the satellite from the wind?' }, { up: up - step * 2, out: load.d * 0.8, x: col });
  cap('tower', { name: 'Escape tower', text: 'If the rocket fails, these motors pull the capsule away in a moment. Most flights throw it away unused.', ask: 'Which part saves the crew if the rocket fails?' });
  if (spec.straps) {
    const b = spec.straps;
    const out = b.d * 0.15;
    const x = (-spec.stages.length / 2 - 1.15) * wide;
    info['b-nozzle'] = { name: b.engines > 1 ? `${b.engines} engines on each` : 'Booster nozzle', text: b.engines > 1 ? 'They burn from the ground up, together with the core.' : 'It steers by swinging a few degrees.', away: { out, x } };
    info['b-body'] = {
      name: b.count > 2 ? `${b.count} boosters` : 'Boosters', text: `${FUELS[b.fuel][1]} Boosters do the heavy work of the first minutes and then fall away.`,
      facts: [['Push in space, each', `${n(b.thrust / 1000)} kN`], ['Burn time', `${n(burnTime(b))} s`], ['Mass each', tonnes(b.dry + b.prop)]],
      ask: 'Which part burns out first and falls away?', away: { out, x, up: b.d * 0.6 },
    };
    info['b-legs'] = { name: 'Landing legs', text: 'Both boosters fly back and land on their own legs, minutes after liftoff.', away: { out: out + b.d * 0.8, x, up: b.d * 0.6 } };
    info['b-fins'] = { name: 'Grid fins', text: FINS, away: { out: out + b.d * 0.4, x, up: b.d * 0.6 } };
    info['b-nose'] = { name: 'Booster nose', text: 'Parts the air. Small motors here push the empty booster away.', away: { out, x, up: b.d * 1.2 } };
  }
  return info;
}
export const rocketExhibit = (m: Mats, spec: RocketSpec, crew: THREE.Object3D | null, look: Livery): Exhibit => {
  const { root } = buildRocket(m, spec, crew, look);
  return { root, parts: gather(root, rocketInfo(spec)), columns: true };
};

// ------------------------------------------------------------ spacecraft

const ORION: Record<string, Info> = {
  engines: { name: 'Engines', text: 'One main engine that flew on the Space Shuttle, eight helpers, and small thrusters for turning.', ask: 'Which part changes Orion’s path in space?', away: { up: -2.4 } },
  tanks: { name: 'Service module', text: 'Built in Europe. It carries propellant, 240 litres of water, oxygen and nitrogen, and gets rid of heat.', facts: [['Width', '5.2 m with its cover'], ['Propellant', '8.6 t']], ask: 'Which part carries water and air for the crew?', away: {} },
  wings: { name: 'Solar wings', text: 'Four wings turn to follow the Sun and make 11 kilowatts, about as much as two homes use.', facts: [['Tip to tip', '19 m']], ask: 'Which part makes electricity?', away: { out: 3.4 } },
  shield: { name: 'Heat shield', text: 'The largest of its kind, 5 metres across. It meets air at 11 km/s and reaches about 2,800 °C.', ask: 'Which part faces 2,800 degrees?', away: { up: 3.4 } },
  crew: { name: 'Crew module', text: 'Room for four people for 21 days. The only part that comes home.', facts: [['Living space', '9 m³']], ask: 'Which part comes home?', away: { up: 5.6 } },
  bay: { name: 'Docking and parachute bay', text: 'Holds the docking port and eleven parachutes. The last three are 35 metres wide each.', ask: 'Where are the parachutes packed?', away: { up: 8.2 } },
};
export async function orionExhibit(m: Mats): Promise<Exhibit> {
  const root = new THREE.Group();
  const service = buildServiceModule(m);
  const crew = await loadCrewModule(m);
  crew.traverse((o) => {
    if (o instanceof THREE.Mesh) o.userData.part = o.material === m.shield ? 'shield' : o.material === m.dark ? 'bay' : 'crew';
  });
  const inner = new THREE.Group();
  inner.add(service.group, crew);
  inner.position.y = -74.9;
  root.add(inner);
  return { root, parts: gather(root, ORION), above: true };
}

const LANDER: Record<string, Info> = {
  engines: { name: 'Three engines', text: 'They burn hydrogen and oxygen. They can push gently, because a landing needs less force every minute as the tanks empty.', ask: 'Which part slows the lander?', away: { up: -1.2 } },
  legs: { name: 'Legs', text: 'Wide apart, so the tall lander does not fall over on a slope.', facts: [['Safe slope in this game', 'up to 12°']], ask: 'Which part keeps it from falling over?', away: { out: 4 } },
  ladder: { name: 'Porch and ladder', text: 'The cabin is low, so the way down to the ground is short. Apollo crews climbed three metres.', away: { z: 4 } },
  cabin: { name: 'Crew cabin', text: 'Two people live here for about a week. Windows face the landing spot.', ask: 'Where does the crew live?', away: { up: 1.5 } },
  oxygen: { name: 'Oxygen tank', text: 'Sits in an open frame. Oxygen is heavy, so its tank is small and low.', ask: 'Which tank holds the heavy liquid?', away: { up: 5 } },
  hydrogen: { name: 'Hydrogen tank', text: 'Fourteen times lighter than water, so it fills most of the lander.', ask: 'Which tank holds the lightest liquid there is?', away: { up: 9 } },
  panels: { name: 'Solar cells and radiators', text: 'Two sides make power. The other two throw heat away into the dark sky.', away: { up: 9, out: 3.4 } },
  jets: { name: 'Thruster pods', text: 'Sixteen small nozzles tilt and turn the craft.', ask: 'Which part tilts the craft?', away: { up: 5, out: 4 } },
  port: { name: 'Docking port', text: 'Orion or a station joins here. The crew floats through the tunnel.', ask: 'Where does Orion join?', away: { up: 13 } },
  dish: { name: 'Antenna', text: 'Talks to Earth, 1.3 light-seconds away.', away: { up: 13, x: 3 } },
};
export function landerExhibit(m: Mats): Exhibit {
  const { root } = buildLander(m);
  return { root, parts: gather(root, LANDER) };
}

const APOLLO: Record<string, Info> = {
  engine: { name: 'Descent engine', text: 'It could be throttled, so that the crew could hover and look for a flat place.', ask: 'Which part let the crew hover?', away: { up: -1.4 } },
  legs: { name: 'Legs', text: 'Crushable aluminium honeycomb inside took the shock of the landing. They were folded until the ship was in space.', facts: [['Across the legs', '9.4 m']], ask: 'Which part took the shock of landing?', away: { up: -0.6, out: 0 } },
  porch: { name: 'Porch and ladder', text: 'The lowest step hung well above the ground, so the last move was a jump.', ask: 'Where did Armstrong climb down?', away: { z: 2.6 } },
  base: { name: 'Lower half', text: 'Tanks, tools and, on the last three flights, a folded car. Gold-coloured film kept out the heat. It served as the launch pad and stayed on the Moon.', ask: 'Which part is still on the Moon?', away: {} },
  cabin: { name: 'Upper half', text: 'Two people stood in here, without seats, to save weight. It flew them back to orbit with one engine that had to work.', facts: [['Living space', '4.5 m³']], ask: 'Which part brought the crew back to orbit?', away: { up: 2.4 } },
  jets: { name: 'Thruster pods', text: 'Four groups of four small nozzles turned the ship.', ask: 'Which part turned the ship?', away: { up: 2.4, out: 1.8 } },
  dishes: { name: 'Antennas', text: 'One dish talked to Earth. Another was a radar that found the mother ship in orbit.', ask: 'Which part found the mother ship?', away: { up: 4.2 } },
};
export async function apolloExhibit(): Promise<Exhibit> {
  const root = await loadApollo(false);
  return { root, parts: gather(root, APOLLO), above: true };
}

const PROBE: Record<string, Info> = {
  shell: { name: 'Heat shield', text: 'Carbon fibres in resin, up to 14.6 cm thick. It met Jupiter at 47 km/s, and more than half of it burned away.', facts: [['Width', '126 cm'], ['Shell and cover', '213 kg']], ask: 'Which part burned away on purpose?', away: { up: -0.55 } },
  bowl: { name: 'Lower skin', text: 'Titanium with an opening at the very bottom. The mass spectrometer breathes the air through it.', away: { up: -0.12 } },
  skin: { name: 'Instrument section', text: 'It is not airtight. The gas of Jupiter flows in, so the wall does not have to hold the pressure.', facts: [['Width', '66 cm'], ['Mass', '126 kg']], ask: 'Which part lets the air of Jupiter in?', away: {} },
  instruments: { name: 'Windows and sensors', text: 'Seven instruments measure gases, clouds, light, heat, pressure and lightning.', facts: [['Together', '30 kg']], ask: 'Which parts look at the clouds?', away: { out: 0.34 } },
  vanes: { name: 'Spin vanes', text: 'Three small wings turn the probe slowly as it sinks, so that every window sees all sides.', ask: 'What makes the probe turn?', away: { out: 0.42, up: 0.1 } },
  lightning: { name: 'Lightning antenna', text: 'It hears the radio crackle of lightning, even from storms far away.', away: { out: 0.3, up: 0.2 } },
  deck: { name: 'Upper ring', text: 'The three straps of the parachute are fixed here.', away: { up: 0.28 } },
  antenna: { name: 'Radio antenna', text: 'It sent everything up to the Galileo orbiter for almost an hour. Nothing came directly to Earth.', ask: 'Which part spoke to the orbiter?', away: { up: 0.62, x: 0.12 } },
  pack: { name: 'Parachute pack', text: 'A 2.5 m parachute, pulled out by the back cover as it leaves.', ask: 'Where is the parachute?', away: { up: 0.62, x: -0.12 } },
  lid: { name: 'Back cover', text: 'A small parachute fired from a mortar pulls it off after the heat is over.', ask: 'What leaves first, before the parachute opens?', away: { up: 0.95 } },
};
export function probeExhibit(m: Mats): Exhibit {
  const { root, shell, lid, canopy } = buildProbe(m);
  shell.userData.part = 'shell';
  lid.userData.part = 'lid';
  root.remove(canopy);
  return { root, parts: gather(root, PROBE) };
}

// ------------------------------------------------------------ rovers

const ROVER: Record<string, Info> = {
  frame: { name: 'Frame', text: 'A flat bed that carries people, tools and rocks.', facts: [['Top speed', '15 km/h'], ['Steepest slope', '20°']], away: {} },
  wheels: { name: 'Wheels', text: 'Metal, because rubber would turn hard as glass in the cold. Every wheel has its own motor and spring and can steer.', ask: 'Which part would break if it were made of rubber?', away: { out: 1.2, up: -0.1 } },
  battery: { name: 'Batteries', text: 'They must last through a cold night of up to two weeks. Fins on top throw heat into the sky.', ask: 'Which part must survive two weeks of night?', away: { up: 1.1 } },
  drill: { name: 'Drill', text: 'Brings up frozen soil from a metre below.', ask: 'Which part reaches the ice?', away: { x: 1.3, up: 0.3 } },
  tools: { name: 'Tools and rock boxes', text: 'Scoop, hammer and tongs with long handles, because a stiff suit cannot bend down far. Rocks ride home in closed boxes.', ask: 'Which part carries the rocks?', away: { up: 1.5, x: -0.1 } },
  deck: { name: 'Driving deck', text: 'The crew stands. In a stiff suit that is easier than sitting down.', away: { x: -1.3, up: 0.3 } },
  driver: { name: 'Driver', text: 'You.', away: { x: -1.3, up: 1.9 } },
  mast: { name: 'Camera and antenna', text: 'Mission Control can see and drive the rover from Earth when nobody is aboard.', ask: 'Which part lets Earth drive the rover?', away: { up: 1.5, z: -0.9 } },
  lamps: { name: 'Headlights', text: 'At the south pole the Sun is low and shadows are kilometres long.', away: { x: 1.9, up: -0.1 } },
};
export function crewRoverExhibit(m: Mats, suit: THREE.Object3D, look: Livery): Exhibit {
  const { root, pose } = buildCrewRover(m, dressSuit(suit, loadLivery('suit')), look);
  pose(parkRover(flatGround, 0, 0, 0), CREW_ROVER, true, flatGround);
  return { root, parts: gather(root, ROVER) };
}

const WALKER: Record<string, Info> = {
  deck: { name: 'Deck', text: 'A flat hexagon that can carry a load. The legs keep it almost level on any slope.', facts: [['Width over the wheels', '2.7 m'], ['Tallest', 'about 2 m']], ask: 'Which part stays level?', away: {} },
  legs: { name: 'Legs', text: 'Six legs with a hip and a knee. They make the robot taller or lower, and three at a time carry it while the others step.', ask: 'Which part lets it step over a rock?', away: { out: 0.75 } },
  wheels: { name: 'Wheels', text: 'On good ground the robot rolls. On bad ground it locks the wheels and stands on them like feet.', ask: 'Which part is a foot and a wheel?', away: { out: 1.5, up: -0.05 } },
  battery: { name: 'Battery and solar cells', text: 'They feed a motor in every joint and every wheel.', away: { up: 0.5 } },
  mast: { name: 'Stereo cameras', text: 'Two eyes, so that it can measure how far a rock is.', ask: 'Which part measures distance?', away: { up: 1.05 } },
  lamps: { name: 'Headlights', text: 'For craters where the Sun never shines.', away: { x: 0.7 } },
  drill: { name: 'Drill', text: 'Slides out under the front edge and takes a sample while the legs hold the robot still.', ask: 'Which part takes a sample?', away: { up: -0.5, x: 0.9 } },
};
export function striderExhibit(m: Mats, look: Livery): Exhibit {
  const { root, pose } = buildStrider(m, look);
  pose(parkRover(flatGround, 0, 0, 0), STRIDER, false, flatGround);
  return { root, parts: gather(root, WALKER), above: true };
}

const PERSEVERANCE: Record<string, Info> = {
  wheels: { name: 'Wheels and rockers', text: 'Six aluminium wheels with 48 ridges each. They hang on tubes and pivots without springs, and all six stay down over rocks as tall as a wheel.', facts: [['Wheel diameter', '52.5 cm'], ['Pace', '150 m an hour']], ask: 'Which part keeps the rover level over rocks?', away: { up: -0.35 } },
  body: { name: 'Body', text: 'A warm box for the computers. Outside it can fall to 90 degrees below zero.', facts: [['Rover mass', '1,025 kg']], ask: 'Which part keeps the computers warm?', away: { up: 0.9 } },
  power: { name: 'Nuclear battery', text: 'Plutonium gives off heat for decades, and that makes 110 watts. No Sun needed.', ask: 'Which part works without the Sun?', away: { up: 0.9, x: -1.1 } },
  mast: { name: 'Mast and cameras', text: 'Two eyes for 3D pictures, and a laser that turns a spot of rock into glowing gas.', ask: 'Which part can hit a rock with a laser?', away: { up: 2 } },
  arm: { name: 'Robot arm', text: 'Two metres long with a drill at the end. It cuts chalk-sized pieces of rock.', facts: [['Tools', 'drill, X-ray, laser, camera']], ask: 'Which part drills the rock?', away: { up: 0.5, x: 1.5 } },
  lab: { name: 'Sample store and cover', text: 'Tubes with rock are sealed here and wait for a trip to Earth.', ask: 'Where are the samples sealed?', away: { up: 1.6, x: 0.5 } },
  eyes: { name: 'Hazard cameras', text: 'Low cameras watch for rocks, so the rover can drive by itself.', away: { up: 0.35, x: 0.8 } },
};
const NODES: Record<string, string> = {
  Wheels_objs: 'wheels', suspension: 'wheels', Body: 'body', Body_Parts: 'body', Name_Chips: 'body', Up_Look_Camera: 'body', Empty: 'body', rtg: 'power', Cylinder: 'mast',
  'arm.003': 'arm', 'arm.001': 'arm', arm_cable_etc: 'arm', calibration_target: 'arm', Armature: 'arm', arm_01_joint: 'lab', arm_02_joint: 'lab', lab: 'lab', box: 'lab',
  hazcams_front: 'eyes', hazcams_front_cover: 'eyes', hazcams_rear_cover_l: 'eyes', hazcams_rear_cover_r: 'eyes',
};
export async function perseveranceExhibit(): Promise<Exhibit> {
  const { scene } = await getSharedGLTFLoader().loadAsync('/assets/crafts/perseverance.glb');
  const root = new THREE.Group();
  scene.rotation.y = Math.PI / 2;
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.12, metalness: 0.4 });
  // The loader drops dots from names.
  const clean = Object.fromEntries(Object.entries(NODES).map(([k, id]) => [THREE.PropertyBinding.sanitizeNodeName(k), id]));
  for (const o of scene.children) if (clean[o.name]) o.userData.part = clean[o.name];
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    if (o.material instanceof THREE.MeshPhysicalMaterial && o.material.transmission > 0) o.material = glass;
  });
  splitWheels(scene);
  root.add(scene);
  return { root, parts: gather(root, PERSEVERANCE) };
}

// ------------------------------------------------------------ people

const SUIT: Record<string, Info> = {
  helmet: { name: 'Helmet', text: 'A clear bubble with a gold visor that works like sunglasses. Lights and a camera sit beside it.', ask: 'Which part works like sunglasses?', away: { up: 0.75 } },
  pack: { name: 'Life-support pack', text: 'Oxygen, a fan, a radio and a cooler. It also takes out the carbon dioxide you breathe out.', facts: [['Lasts', 'about 8 hours']], ask: 'Which part lets you breathe?', away: { up: 0.35, z: -0.75 } },
  chest: { name: 'Hard upper body', text: 'A stiff shell everything else bolts to. On this suit the crew climbs in through the back.', ask: 'Which part does everything else bolt to?', away: { up: 0.35 } },
  arms: { name: 'Arms and gloves', text: 'Bearings turn at the shoulder, elbow and wrist. Gloves are the hardest part: every grip squeezes a balloon.', ask: 'Which part has the hardest job for its makers?', away: { up: 0.35, out: 0.5 } },
  waist: { name: 'Waist', text: 'Bearings here let you bend and turn. Apollo suits could not, so crews hopped.', ask: 'Which part lets you bend down?', away: { up: 0.1 } },
  legs: { name: 'Legs', text: 'Many layers: an air-tight bladder, a strong net, and a cover against dust and tiny meteorites.', away: { up: -0.02, out: 0.22 } },
  boots: { name: 'Boots', text: 'Moon dust is as sharp as broken glass, and shadowed ground can be colder than 200 degrees below zero.', ask: 'Which part touches the sharpest dust?', away: { up: -0.35, out: 0.22 } },
};
function suitPart(x: number, y: number, z: number): string {
  if (y < 0.32) return 'boots';
  if (y < 0.76) return 'legs';
  if ((Math.abs(x) > 0.27 && y > 0.98) || z > 0.3) return 'arms';
  if (z < -0.19 && y > 0.95 && y < 1.8) return 'pack';
  if (y > 1.6) return 'helmet';
  return y > 1.08 ? 'chest' : 'waist';
}
/** Cuts along flat planes: [axis, position]. Triangles that cross one are split, so the edges come out straight. */
function slice(g: THREE.BufferGeometry, planes: Array<[number, number]>): THREE.BufferGeometry {
  const names = Object.keys(g.attributes);
  const sizes = names.map((n) => g.getAttribute(n).itemSize);
  const offset = names.indexOf('position') === 0 ? 0 : sizes.slice(0, names.indexOf('position')).reduce((a, b) => a + b, 0);
  const index = g.getIndex()!;
  const corner = (i: number) => names.flatMap((n, k) => Array.from({ length: sizes[k] }, (_, c) => g.getAttribute(n).getComponent(i, c)));
  let list: number[][][] = [];
  for (let i = 0; i < index.count; i += 3) list.push([corner(index.getX(i)), corner(index.getX(i + 1)), corner(index.getX(i + 2))]);
  for (const [axis, at] of planes) {
    const next: number[][][] = [];
    for (const tri of list) {
      const side = tri.map((c) => c[offset + axis] - at);
      if (side.every((d) => d >= 0) || side.every((d) => d <= 0)) {
        next.push(tri);
        continue;
      }
      for (const sign of [1, -1]) {
        const poly: number[][] = [];
        for (let k = 0; k < 3; k++) {
          const [a, b, da, db] = [tri[k], tri[(k + 1) % 3], side[k] * sign, side[(k + 1) % 3] * sign];
          if (da >= 0) poly.push(a);
          if (da * db < 0) poly.push(a.map((v, c) => v + ((b[c] - v) * da) / (da - db)));
        }
        for (let k = 2; k < poly.length; k++) next.push([poly[0], poly[k - 1], poly[k]]);
      }
    }
    list = next;
  }
  const flat = list.flat();
  const out = new THREE.BufferGeometry();
  let from = 0;
  names.forEach((n, k) => {
    const a = new Float32Array(flat.length * sizes[k]);
    flat.forEach((c, i) => { for (let j = 0; j < sizes[k]; j++) a[i * sizes[k] + j] = c[from + j]; });
    out.setAttribute(n, new THREE.BufferAttribute(a, sizes[k]));
    from += sizes[k];
  });
  return out.setIndex(flat.map((_, i) => i));
}
/** NASA's suit is one piece, so its triangles are sorted by where they lie. Left and right get their own pieces. */
function cutSuit(whole: THREE.BufferGeometry): Map<string, THREE.BufferGeometry> {
  const g = slice(whole, [[1, 0.32], [1, 0.76], [1, 1.08], [1, 1.6], [0, 0.27], [0, -0.27], [2, -0.19]]);
  const pos = g.getAttribute('position');
  const index = g.getIndex()!;
  const sorted = new Map<string, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const t = [0, 1, 2].map((k) => index.getX(i + k));
    const mean = (f: (j: number) => number) => (f(t[0]) + f(t[1]) + f(t[2])) / 3;
    const x = mean((j) => pos.getX(j));
    const id = suitPart(x, mean((j) => pos.getY(j)), mean((j) => pos.getZ(j)));
    const key = ['boots', 'legs', 'arms'].includes(id) ? `${id}${x > 0 ? 'L' : 'R'}` : id;
    const list = sorted.get(key) ?? [];
    list.push(...t);
    sorted.set(key, list);
  }
  const pieces = new Map<string, THREE.BufferGeometry>();
  for (const [key, list] of sorted) {
    // Bounds are measured from the vertices in use, so each piece gets its own.
    const old = [...new Set(list)];
    const to = new Map(old.map((j, k) => [j, k]));
    const cut = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const out = new Float32Array(old.length * a.itemSize);
      old.forEach((j, k) => { for (let c = 0; c < a.itemSize; c++) out[k * a.itemSize + c] = a.getComponent(j, c); });
      cut.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
    }
    pieces.set(key, cut.setIndex(list.map((j) => to.get(j)!)));
  }
  return pieces;
}
const cuts = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
export function suitExhibit(source: THREE.Object3D, look: Livery): Exhibit {
  const dressed = dressSuit(source, look);
  const mesh = suitMesh(dressed);
  // Cutting takes most of a second, so it is done once and every new paint uses the same pieces.
  const pieces = cuts.get(mesh.geometry) ?? cutSuit(mesh.geometry);
  cuts.set(mesh.geometry, pieces);
  const root = new THREE.Group();
  const both = mesh.material as THREE.Material;
  both.side = THREE.DoubleSide;
  for (const [key, cut] of pieces) {
    const o = new THREE.Mesh(cut, both);
    o.castShadow = o.receiveShadow = true;
    o.userData.part = key.replace(/[LR]$/, '');
    root.add(o);
    for (const s of dressed.children.filter((c) => c.userData.on === key)) o.add(s);
  }
  return { root, parts: gather(root, SUIT) };
}
