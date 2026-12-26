<div align="center">

<img src="docs/images/home.webp" alt="Artemis Odyssey: the mission menu beside the SLS rocket on its launch pad" width="100%" />

# Artemis Odyssey

**A spaceflight game in the browser, with real distances and real gravity.**

[**Play it**](https://artemis-odyssey-psi.vercel.app) · [The earlier game](https://artemis-odyssey-psi.vercel.app/?legacy=1) · [Credits](docs/CREDITS.md)

</div>

Fly around the Moon with Artemis II, land near the lunar south pole, drive Perseverance in Jezero crater, or pick any world and go there. No install and no account. Progress is saved in your browser. It needs a computer: phones get a short page with a link to send.

**One key is enough to start: `SPACE` does the next thing.** An orange button means "do this now".

## Missions

| Mission | What you do |
| :-- | :-- |
| **Around the Moon** | Artemis II: launch, leave Earth orbit, loop behind the Moon, enter the air at 11 km/s and splash down |
| **Dock in orbit** | Artemis III: bring Orion to a Moon lander above Earth and join them |
| **Space station** | Dock a capsule in your colours to the ISS, then look at Earth from its window bay |
| **Land on the Moon** | Artemis IV: land on Mons Mouton, walk, drill and drive, then fly back to Orion |
| **Mars** | Ride the heat shield, parachute and rockets down to Jezero, then drill with Perseverance |
| **Free flight** | Land on the Moon, Mars, Mercury, Venus, Ceres or Pluto, visit the six Apollo landers, or drop a probe into Jupiter, Saturn, Uranus or Neptune |
| **Hangar** | Paint any rocket, the rovers and the space suit with any of 250 flags, your words and colours. Build your own and launch it. Take rockets, spacecraft, rovers and a space suit apart |
| **Solar system** | See every planet where it is today and fly to it |

The first five have two levels. **Cadet** gives the flying to the computer and the decisions to you. **Engineer** gives you the controls.

<table>
  <tr>
    <td width="50%"><img src="docs/images/moonwalk.webp" alt="An astronaut bends down to take a sample on the Moon" /><br />Taking a sample on the Moon</td>
    <td width="50%"><img src="docs/images/mars-drill.webp" alt="Perseverance drills into the ground of Jezero crater" /><br />Drilling into clay with Perseverance</td>
  </tr>
  <tr>
    <td><img src="docs/images/parachutes.webp" alt="Orion under its main parachutes" /><br />Orion under its main parachutes</td>
    <td><img src="docs/images/robot-night.webp" alt="A walking robot lights the ground at night" /><br />The walking robot at night</td>
  </tr>
  <tr>
    <td><img src="docs/images/hangar.webp" alt="The crew rover taken apart in the hangar" /><br />The crew rover, taken apart</td>
    <td><img src="docs/images/docking.webp" alt="Orion close to a Moon lander above Earth" /><br />Orion and the lander above Earth</td>
  </tr>
  <tr>
    <td><img src="docs/images/saturn.webp" alt="A probe on its way to Saturn" /><br />A probe on its way to Saturn</td>
    <td><img src="docs/images/solar-system.webp" alt="Map of the solar system" /><br />The solar system today</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/paint.webp" alt="A rocket in the hangar with the flag and name of Uzbekistan" /><br />Your flag and words on a rocket</td>
  </tr>
</table>

## Controls

Each mission lists its own keys under **Controls**. The most useful ones:

| Where | Keys |
| :-- | :-- |
| Everywhere | `SPACE` next order or skip ahead · `Shift` look with the mouse, press again to free it · drag to look around · wheel to zoom · `P` pause · `O` settings, also in full screen |
| Launch | `A` `D` tilt · `W` `S` throttle · `G` autopilot |
| Artemis II in space | `M` swap map and spacecraft · `N` next event · `,` `.` slower, faster time |
| Docking, both missions | `W` `S` closer, back · `A` `D` left, right · `R` `F` up, down · `C` docking camera |
| Landing | `W` `A` `S` `D` move the landing ring or the craft · `R` `F` slower, faster descent · `G` the computer or you |
| On foot | `W` `A` `S` `D` walk · `J` jump · `E` get on or off the rover · `V` first person · `F` helmet lamp |
| Rovers | `W` `A` `S` `D` drive · `F` headlights · `C` height · `1` to `4` drive, crab, spin, crawl or walk · `Q` walking robot in free flight |
| Crew rover | `R` full power · `T` race |

**Settings** open with `O` anywhere, or from every title page and the pause window: music, effects, picture quality, frame counter, camera shake, mouse speed and direction, full screen. If the game stutters, choose Low quality.

**Take a photo** in the pause window frees the camera: fly around the scene and save the picture without the panels.

## What is real

- **Flight.** Gravity, orbits, fuel and air are calculated in SI units, apart from the drawing code, and tested on their own.
- **Ground.** The Moon and Jezero landing sites are built from measured height maps. Other landing places start from global maps, with small detail added by the game.
- **Models.** Orion's crew module, the RS-25 engine, the launch tower, the space suit and Perseverance are based on NASA models. The rest is drawn for this game.

What is simplified or estimated:

- Rocket masses and thrusts are rounded public figures and have not all been checked against primary sources. Those of Starship and New Glenn are estimates.
- The number of parachute rings, the colour pattern and the open width are estimates.
- Dates, timing and work on the ground in the Artemis III, Artemis IV and Mars missions are a scenario.

Music is by [Scott Buckley](https://www.scottbuckley.com.au) (CC BY 4.0), effects by [Kenney](https://kenney.nl) (CC0) and NASA. Sources and licences of sounds, maps, models and fonts are in [docs/CREDITS.md](docs/CREDITS.md) and [assets-src/SOURCES.md](assets-src/SOURCES.md).

## Run it

You need Node.js 22.12 or newer.

```bash
npm install
npm run dev      # http://localhost:3000
```

| Command | What it does |
| :-- | :-- |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serves that build |
| `npm run lint` | Type check |
| `npm test` | All unit tests |

No API key is needed for the new game. Links open a mission directly, for example `/?mission=moon`, `/?mission=free&world=venus` or `/?mission=launch&rocket=falcon`.

## Code

React 19, TypeScript, Three.js and Vite.

```text
src/
├── sim/        Physics and mission rules: no React, no Three.js
├── flight/     Artemis II
├── dock/       Docking to a lander and to the ISS, and the parts shared by the short missions
├── moon/       Moon, Mars and free flight: ground, rovers, suit
├── dive/       Probes into the giant planets
├── launch/     Launching any rocket from the hangar
├── hangar/     Exploded views and the rocket builder
├── solar/      Map of the solar system
├── game/       Sound, settings, picture quality, mouse look and loading; also logic of the earlier game
├── three/, components/, App.tsx    The earlier game
└── main.tsx    Chooses the page from the address
tools/          Scripts that build the terrain and check the models
```

Every page shows its menu first. Shaders are compiled in the background (`src/game/warm.ts`), so the page stays usable while the 3D view gets ready.

## The earlier game

Artemis Odyssey began as an entry for the NASA Space Apps Challenge: a four-mission campaign with a control-room look. It was replaced in December 2026 but is still here to play at [`/?legacy=1`](https://artemis-odyssey-psi.vercel.app/?legacy=1).

<table>
  <tr>
    <td width="50%"><img src="docs/images/old-title.webp" alt="Title screen of the earlier game" /><br />Title screen</td>
    <td width="50%"><img src="docs/images/old-hardware-bay.webp" alt="Hardware Bay of the earlier game with the SLS rocket" /><br />Hardware Bay</td>
  </tr>
  <tr>
    <td><img src="docs/images/artemis-hero-banner.webp" alt="Banner art of the earlier game" /><br />Its banner (artwork, not a screenshot)</td>
    <td><img src="docs/images/mission-architecture-diagram.webp" alt="The four stages of the earlier campaign" /><br />Its four-stage campaign</td>
  </tr>
</table>

| | Earlier game | Now |
| :-- | :-- | :-- |
| Missions | One campaign: Artemis II, III, IV and Mars | The same four, open from the start, plus free flight |
| Worlds to land on | Moon and Mars | Moon, Mars, Mercury, Venus, Ceres and Pluto, and probes into four giants |
| Rovers | VIPER with drive, crab, spin and walk modes | Crew rover, walking robot and Perseverance |
| Rockets to fly | SLS | SLS, Saturn V, Falcon 9, Falcon Heavy, Soyuz 2, Ariane 64, Long March 5, New Glenn, Starship and your own |
| Look | Blue control room | Black plates, white lines, one orange signal |

Only in the earlier game: the TDRS, JWST, Voyager, VIPER and ISS exhibits, with their fact sheets, the astronaut notebook, achievements, and live NASA space weather (DONKI) and biology (OSDR) data.

On the live site the earlier game runs without its live data, because that needs `server.ts`. With `npm run dev` the data works. It now plays the music of the new game.

Its full description is in [the old README](https://github.com/MusayevDoniyor/Artemis-Odyssey-3d-Mission-Simulator/blob/d66757d/README.md).

---

Artemis Odyssey is an independent project. It is not made, endorsed or sponsored by NASA.
