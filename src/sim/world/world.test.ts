import assert from 'node:assert/strict';
import test from 'node:test';
import { flatGround, type Ground } from '../lunar/ground';
import { HOT, MOON_LAYERS, startDrill, stepDrill } from './drill';
import { CREW_ROVER, drive, parkRover, PERSEVERANCE, restPose, STRIDER, type Rover } from './rover';
import { Surface } from './surface';

const MOON_G = 1.62;
const ramp = (deg: number): Ground => ({ height: (x) => Math.max(0, x) * Math.tan((deg * Math.PI) / 180) });
function run(r: Rover, ground: Ground, g: number, go: number, turn: number, seconds: number, spec = CREW_ROVER): Rover {
  for (let t = 0; t < seconds; t += 0.02) drive(r, spec, ground, g, go, turn, 0.02);
  return r;
}

test('right turns the rover right, forwards and on the spot', () => {
  const moving = run(parkRover(flatGround, 0, 0, 0), flatGround, MOON_G, 1, 1, 4);
  assert.ok(moving.yaw > 0.2 && moving.z > 0.5, JSON.stringify(moving));
  const still = run(parkRover(flatGround, 0, 0, 0), flatGround, MOON_G, 0, 1, 1);
  assert.ok(still.yaw > 0.2 && Math.abs(still.x) < 0.1);
  const left = run(parkRover(flatGround, 0, 0, 0), flatGround, MOON_G, 1, -1, 4);
  assert.ok(left.yaw < -0.2 && left.z < -0.5);
});
test('crab mode moves right without turning', () => {
  const r = parkRover(flatGround, 0, 0, 0);
  r.mode = 'crab';
  run(r, flatGround, MOON_G, 1, 1, 4);
  assert.ok(r.z > 2 && Math.abs(r.yaw) < 1e-6);
});
test('the crew rover reaches 15 km/h and stops', () => {
  const r = run(parkRover(flatGround, 0, 0, 0), flatGround, MOON_G, 1, 0, 12);
  assert.ok(Math.abs(r.v - 15 / 3.6) < 0.1, `${r.v}`);
  run(r, flatGround, MOON_G, 0, 0, 12);
  assert.equal(r.v, 0);
});
test('full power nearly doubles the speed of the crew rover and leaves Perseverance as slow as it is', () => {
  const top = (spec: typeof CREW_ROVER) => {
    const r = parkRover(flatGround, 0, 0, 0);
    for (let t = 0; t < 25; t += 0.02) drive(r, spec, flatGround, MOON_G, 1, 0, 0.02, true);
    return r.v;
  };
  assert.ok(Math.abs(top(CREW_ROVER) * 3.6 - 28.5) < 0.6);
  assert.ok(Math.abs(top(PERSEVERANCE) - 4.23) < 0.05);
});
test('it climbs 18 degrees but not 35', () => {
  assert.ok(run(parkRover(ramp(18), 5, 0, 0), ramp(18), MOON_G, 1, 0, 20).x > 20);
  assert.ok(run(parkRover(ramp(35), 5, 0, 0), ramp(35), MOON_G, 1, 0, 20).x < 6);
});
test('it leaves the ground over a crest on Ceres, not on Mars', () => {
  const crest: Ground = { height: (x) => (x < 20 ? 0 : x < 40 ? (x - 20) * 0.2 : 4 - Math.min(6, (x - 40) * 0.3)) };
  const flew = (g: number) => {
    const r = parkRover(crest, 0, 0, 0);
    let top = 0;
    for (let t = 0; t < 70; t += 0.02) {
      drive(r, CREW_ROVER, crest, g, 1, 0, 0.02);
      top = Math.max(top, r.y - restPose(crest, CREW_ROVER, r.x, r.z, r.yaw).y);
    }
    return top;
  };
  assert.ok(flew(0.284) > 3 * Math.max(0.05, flew(3.73)), `${flew(0.284)} ${flew(3.73)}`);
});
test('a parked rover stays parked on a slope', () => {
  const r = run(parkRover(ramp(15), 30, 0, 0), ramp(15), MOON_G, 0, 0, 30);
  assert.ok(Math.abs(r.x - 30) < 0.1, `${r.x}`);
});
test('Perseverance covers about 152 metres in an hour of its own time', () => {
  const r = run(parkRover(flatGround, 0, 0, 0), flatGround, 3.73, 1, 0, 3600 / PERSEVERANCE.lapse, PERSEVERANCE);
  assert.ok(Math.abs(r.odometer - 152) < 6, `${r.odometer}`);
});
test('the patient drill keeps the ice, the hasty one cooks it', () => {
  const calm = startDrill(MOON_LAYERS, -170, true);
  let t = 0;
  while (!stepDrill(calm, MOON_LAYERS, 0.02)) t += 0.02;
  assert.equal(calm.cooked, 0);
  assert.ok(t < 45, `${t}`);
  const hasty = startDrill(MOON_LAYERS, -170, false);
  hasty.running = true;
  while (!stepDrill(hasty, MOON_LAYERS, 0.02));
  assert.ok(hasty.cooked > 2 && hasty.temp > HOT);
});

test('wheels roll forward and back without a jump, and the two sides turn against each other on the spot', () => {
  const r = parkRover(flatGround, 0, 0, 0);
  const go = (way: number, turn: number, t: number) => { for (let i = 0; i < t / 0.02; i++) drive(r, CREW_ROVER, flatGround, 1.62, way, turn, 0.02); };
  go(1, 0, 6);
  const far = r.rolled[0];
  // Wheels slip a little on loose soil, so they roll further than the rover goes.
  assert.ok(far * CREW_ROVER.wheel >= r.x && far * CREW_ROVER.wheel < r.x * 1.15, `rolled ${far * CREW_ROVER.wheel} m over ${r.x} m`);
  go(0, 0, 8);
  const stopped = r.rolled[0];
  assert.ok(stopped >= far);
  go(-1, 0, 4);
  assert.ok(r.rolled[0] < stopped);
  go(0, 0, 8);
  const [left, right] = r.rolled;
  r.mode = 'spin';
  go(0, 1, 2);
  assert.ok(r.yaw > 0.5 && r.rolled[0] > left && r.rolled[1] < right);
});
test('a rover standing high tips over in a turn that a low one survives', () => {
  const turn = (stance: 'low' | 'high') => {
    const r = parkRover(flatGround, 0, 0, 0);
    r.stance = stance;
    let most = 0;
    for (let i = 0; i < 400; i++) {
      drive(r, CREW_ROVER, flatGround, 1.62, 1, i > 200 ? 1 : 0, 0.02);
      most = Math.max(most, r.lean);
    }
    return most;
  };
  assert.ok(turn('high') > turn('low') * 1.5, `${turn('high')} against ${turn('low')}`);
});
test('a low belly rubs on a ridge that a high one clears', () => {
  const ridge = { height: (x: number) => 0.6 * Math.exp(-(((x - 4) / 0.5) ** 2)) };
  const cross = (stance: 'low' | 'high') => {
    const r = parkRover(ridge, 0, 0, 0);
    r.stance = stance;
    r.lift = CREW_ROVER.raise![stance === 'low' ? 0 : 1];
    let rubbed = false;
    for (let i = 0; i < 400; i++) {
      drive(r, CREW_ROVER, ridge, 1.62, 0.4, 0, 0.02);
      rubbed ||= r.scrapes;
    }
    return rubbed;
  };
  assert.ok(cross('low') && !cross('high'));
});
test('the walking robot climbs on its feet where its wheels only slip', () => {
  const hill = { height: (x: number) => x * Math.tan((38 * Math.PI) / 180) };
  const climb = (mode: 'drive' | 'step') => {
    const r = parkRover(hill, 0, 0, 0);
    Object.assign(r, restPose(hill, STRIDER, 0, 0, 0), { mode });
    for (let i = 0; i < 500; i++) drive(r, STRIDER, hill, 1.62, 1, 0, 0.02);
    return r.x;
  };
  assert.ok(climb('step') > 2, `walked ${climb('step')} m`);
  assert.ok(climb('drive') < 0, `rolled ${climb('drive')} m`);
});
test('the player takes over the robot and comes back, and both vehicles stay where they were left', () => {
  const place = { ground: flatGround, g: 1.62, radius: 1.7e6, earth: null };
  const s = new Surface(place, [0, 0], CREW_ROVER, 5, [], true, () => {}, STRIDER);
  const crew = [s.rover.x, s.rover.z];
  const robot = [s.other!.rover.x, s.other!.rover.z];
  assert.ok(Math.hypot(crew[0] - robot[0], crew[1] - robot[1]) > 6);
  assert.ok(s.swap() && s.remote && s.riding && s.spec === STRIDER);
  s.toggleLights();
  for (let i = 0; i < 300; i++) s.step(0.02, 1, 0);
  assert.ok(Math.hypot(s.rover.x - robot[0], s.rover.z - robot[1]) > 5 && s.rover.lights);
  assert.ok(s.swap() && !s.remote && !s.riding && s.spec === CREW_ROVER);
  assert.ok(Math.hypot(s.rover.x - crew[0], s.rover.z - crew[1]) < 0.1 && !s.rover.lights && s.other!.rover.lights);
});
test('a checkpoint from before the lights and legs still drives', () => {
  const place = { ground: flatGround, g: 1.62, radius: 1.7e6, earth: null };
  const make = () => new Surface(place, [0, 0], CREW_ROVER, 5, ['rock'], true, () => {});
  const old = JSON.parse(JSON.stringify(make().snapshot()));
  for (const k of ['lights', 'stance', 'lift', 'rate', 'rolled', 'gait', 'scrapes']) delete old.rover[k];
  const s = make().restore(old);
  s.riding = true;
  for (let i = 0; i < 100; i++) s.step(0.02, 1, 0.3);
  for (const n of [s.rover.x, s.rover.lift, s.rover.rate, s.rover.gait, ...s.rover.rolled]) assert.ok(Number.isFinite(n));
});
/** A crew rover on flat ground, with the player at the wheel, pointed along +x from (30, 0). */
function onFlat(said: string[] = []): Surface {
  const place = { ground: flatGround, g: 1.62, radius: 1.7e6, earth: null };
  const s = new Surface(place, [0, 0], CREW_ROVER, 5, [], true, (t) => said.push(t));
  s.riding = true;
  Object.assign(s.rover, { x: 30, z: 0, yaw: 0, v: 0 });
  return s;
}
test('a rock stops the rover, with a knock that depends on the speed', () => {
  const hit = (v: number) => {
    const said: string[] = [];
    const s = onFlat(said);
    s.finds = [{ x: 36, z: 0, done: false }] as Surface['finds'];
    s.rover.v = v;
    let shock = 0;
    for (let i = 0; i < 400; i++) {
      s.step(0.02, 1, 0);
      shock = Math.max(shock, s.shock);
    }
    assert.ok(s.rover.x < 35, `drove to ${s.rover.x}`);
    assert.ok(said.some((t) => /rock/i.test(t)));
    return shock;
  };
  assert.ok(hit(7) > hit(0) + 0.1);
});
test('the rover cannot enter the ship and slides along a glancing obstacle', () => {
  const s = onFlat();
  Object.assign(s.rover, { x: -20, z: 0 });
  for (let i = 0; i < 700; i++) s.step(0.02, 1, 0);
  assert.ok(Math.hypot(s.rover.x, s.rover.z) > s.keep);
  const t = onFlat();
  t.finds = [{ x: 36, z: 1.5, done: false }] as Surface['finds'];
  for (let i = 0; i < 500; i++) t.step(0.02, 1, 0);
  assert.ok(t.rover.x > 40, `${t.rover.x}`);
});
test('a pole of the race falls over and costs time', () => {
  const s = onFlat();
  assert.ok(s.startRace());
  const pole = s.race!.poles[0];
  Object.assign(s.rover, { x: pole.x - 4, z: pole.z, yaw: 0, v: 3 });
  const before = s.race!.time;
  for (let i = 0; i < 150; i++) s.step(0.02, 1, 0);
  assert.ok(pole.down && s.race!.time - before > 5.5);
});
test('Perseverance stops at a rock too, and sampling takes a few seconds', () => {
  const place = { ground: flatGround, g: 3.71, radius: 3.4e6, earth: null };
  const s = new Surface(place, [0, 0], PERSEVERANCE, 0, [], true, () => {});
  Object.assign(s.rover, { x: 30, z: 0, yaw: 0, v: 0 });
  s.finds = [{ x: 36, z: 0, done: false }] as Surface['finds'];
  for (let i = 0; i < 600; i++) s.step(0.02, 1, 0);
  assert.ok(s.rover.x > 31 && s.rover.x < 35, `${s.rover.x}`);
  const got: string[] = [];
  s.sample(() => got.push('core'));
  const { x } = s.rover;
  s.step(0.02, 1, 0);
  assert.ok(s.busy && got.length === 0 && s.rover.x === x);
  for (let i = 0; i < 200; i++) s.step(0.02, 0, 0);
  assert.ok(!s.busy && got.includes('core'));
});
test('right turns the rover right on the spot, forward and backing up', () => {
  for (const spec of [CREW_ROVER, STRIDER]) {
    for (const way of [1, 0, -1]) {
      const r = parkRover(flatGround, 0, 0, 0);
      let least = Infinity;
      for (let i = 0; i < 300; i++) {
        const before = r.yaw;
        drive(r, spec, flatGround, 1.62, way, 1, 0.02);
        if (i > 25) least = Math.min(least, r.yaw - before);
      }
      assert.ok(least > 0, `${spec.name} ${way}: ${least}`);
      if (way < 0) assert.ok(r.v < 0);
    }
  }
});
