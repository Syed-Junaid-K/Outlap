# Outlap plan

## What makes it different

Cone-racing games and Formula Student mods for existing simulators already exist. Outlap's difference is that you bring your own CAD model and your own track, set real specs, and send someone a link they can open and drive with no install. When choosing what to build, favour that and the quality of the physics.

## Decisions

| Decision | Reason |
|---|---|
| Browser game, not Godot or Bevy | No install, a shared car is just a URL, and CAD files can be processed on the page. The tracks are flat tarmac plus cones, so a scene editor adds little. |
| Physics in Rust, compiled to WASM | Fast and deterministic. The same code can re-run a lap on a server to check leaderboard times. |
| Custom vehicle model, no physics engine | Tyres, weight transfer and drivetrain are the whole game. A general rigid-body engine doesn't help with them. |
| The uploaded model is visual only | Physics can't be read from a mesh. The player marks the wheel centres and enters mass and centre of gravity. Collisions use a simple box. |
| GLB first, STEP later | SolidWorks can export GLB. STEP can be added in the browser with an OpenCascade WASM build. |
| Tyre grip coefficient falls as load rises | Without this, adding weight does nothing in corners and most build choices stop mattering. |
| Battery size limits power as well as adding weight | Otherwise the smallest battery always wins. |
| No fuel tank choice until Endurance exists | A few kilograms of fuel makes almost no difference in short events. |
| Made-up names for parts | Real exhaust and tyre brands are trademarks. |
| Every `CarSpec` value is adjustable in a settings page from Phase 1 | Handling is tuned by driving, so changing a value has to be quick. The reference car is the default, reset goes back to it, and named setups are saved in the browser. |
| Front roll stiffness and differential lock are part of `CarSpec` | They largely decide whether the car pushes wide or spins. In a trial model each moved the skidpad lap by 0.3 to 0.5 s. |
| `gear` is the gear wanted, not "up" or "down" | Input is read less often than the physics steps, so a repeated "up" could shift twice. |
| Steering keys and sticks ask for a slip angle, not a wheel angle | Full lock on a key press just ploughs on. A held key or a full stick turns the front wheels to where they grip best, and at rest they follow the way the car is moving, which catches slides. Keys also ease off the pedals when a tyre slides, but gamepad triggers don't. All of this happens before `step()`, so a replay only needs the controls. |
| A steering wheel gets no steering help | The driver's hands do that job. Every wheel numbers its controls differently, so the player moves each one once. There is no force feedback because browsers have no standard way to drive the motor. |
| Cones and timing stay outside the physics | A cone is too light to slow the car. Runs are worked out from the car's path, so a server that re-runs the physics can re-time the lap too. |
| Runs are timed by the nose, to a fraction of a step | That is what a light gate sees. Rounding to whole steps could be 4 ms out, and times are shown to 1 ms. |
| Players bring their own tracks, drawn in the game or from a cone file | Drawing needs no other software. Driverless teams already have cone files. |
| A drawn track is stored as its corners | They are rounded into straights and bends, so it is laid out, timed and checked like the built-in tracks. The list is short enough to fit in a share link later, with no server. |
| Cone files are the CSV that FSDS and EUFS share | It is the closest thing to a standard. The file has no route in it, so the game follows the gaps between blue cones on the left and yellow on the right. |
| No reverse gear, a reset key instead | The rules ban reversing, and a reset gets a spun car going faster. |

## The contract

Agreed in December 2026. Change either only after asking.

**`CarSpec`**: versioned JSON (`"version": 1`), SI units.

- identity: name, class (`formula` or `kart`)
- chassis: total mass including driver, wheelbase, front and rear track width, centre of gravity height, front weight fraction, yaw inertia (estimated if not given), front share of roll stiffness
- tyres: compound, radius, width, peak friction at 750 N, load sensitivity (share of grip lost for each extra 750 N). Compound and width are labels for now: the physics doesn't read them.
- aero: drag area, downforce area, front downforce fraction
- brakes: maximum force, front bias
- steering: maximum angle
- differential: lock (share of drive torque that can move to the slower rear wheel, 0 is open)
- powertrain, one of:
  - `cv`: engine torque curve, gear ratios, final drive, efficiency
  - `ev`: motor torque curve, battery power limit, gear ratio, efficiency

**`car.step(state, inputs, dt) -> state`**: `Car::new(spec)` checks the spec first. Inputs are throttle and brake (0 to 1), steer (-1 to 1, positive is left) and the gear wanted. Fixed timestep of 1/240 s, with rendering interpolated between steps.

## Physics targets

These come from a rough hand model, so treat them as sanity checks. Replace them with measured data from a real car when there is some.

Reference car: 300 kg with driver, 80 kW, 90% drivetrain efficiency, wheelbase 1.55 m, track 1.2 m, centre of gravity 0.30 m high, 55% of weight on the rear, rear-wheel drive, drag area 1.2 m², downforce area 2.0 m², air density 1.2 kg/m³. Tyre friction 1.4 at 750 N per tyre, falling 12% for each extra 750 N.

| Test | Target |
|---|---|
| 75 m from standstill, timed after 0.3 m of rollout | about 3.8 s, within 8% |
| Steady circle of 9.125 m radius (the skidpad driving line) | about 5.15 s a lap, within 8% |
| Same car with 30 kg more | slower at both |
| Same power, less mass | never slower in a straight line |
| Same inputs twice | identical state, bit for bit |
| Car at rest, no inputs | stays at rest with no jitter |

Where the physics stands: 75 m in 3.90 s (+2.5%) with the throttle held at the best slip, and 5.42 s a skidpad lap (+5.2%). Both are on the slow side because the hand model leaves out the inertia of the wheels and the drag of steered tyres. Flat out from the line, the wheels spin and 75 m takes about 4.13 s.

Watch out for low speed: slip ratio and slip angle divide by speed, so they need careful handling near zero.

## Track and class rules

Checked in December 2026 against the Formula Bharat 2027 rules V1.4 (25 November 2026) and the Formula Student 2026 rules. Check again when a newer version comes out.

- CV: four-stroke, 710 cc maximum
- EV: 80 kW maximum
- Acceleration: 75 m straight, with the car staged 0.30 m behind the start line
- Skidpad: inner circles 15.25 m across, outer circles 21.25 m, centres 18.25 m apart
- Autocross: under 1.5 km, at least 3 m wide, straights up to 80 m, slalom cones 7.5 to 12 m apart
- Turning circle: the car must be able to turn round inside 9 m, which sets the least steering lock
- Skidpad run: two laps of the right circle, then two of the left. The second lap of each is timed, and the run is their average
- Penalties: a cone knocked over or moved costs 0.2 s on the skidpad and 2 s elsewhere. All four wheels off the track costs 10 s in autocross and ends the run in the other two. So does missing a slalom gate, once for each slalom

The run order and penalties come from the Formula Student 2027 rules v1.0, chapters D 4 to D 6 and D 10. They haven't been compared with Formula Bharat's.

## Phases

### Phase 1: a box car that is good to drive

- [x] Repo, workspace, linting, CI that runs the tests on every push
- [x] `CarSpec` and `step()` agreed
- [x] Tests for the targets above
- [x] Physics: four wheels, load-sensitive tyres with combined slip, weight transfer, drag, downforce, rear-wheel drive
- [x] Box car on a flat plane with skidpad cones, chase camera, keyboard and gamepad
- [x] Small debug panel: speed, lateral g, load and slip at each wheel
- [x] Settings page: every `CarSpec` value adjustable, reset to the defaults, save named setups

Done when the tests pass, it holds 60 fps on a weak laptop, and the car is predictable: it slides when pushed too hard and the slide can be caught.

Where it stands: the tests pass, and the car was driven by hand and judged good in December 2026. It runs at 144 fps on Intel UHD integrated graphics, but hasn't been tried on a weaker laptop. CI passes on x86 and ARM, so native Rust and WASM give the same bits on both.

### Phase 2: a real car (current)

- [ ] Load a real Formula Student car GLB in place of the box, with wheels that spin and steer
- [x] Lap timer, cone hits and penalties, with the best run at each event kept in the browser
- [x] Acceleration and autocross tracks. The autocross is our own 456 m layout
- [x] Own tracks: draw one from corner to corner, or load a cone file. Kept in the browser. Tried on 24 real simulator maps: 21 can be driven, and the others are refused with a reason (a skidpad, a 20 m circle and one with 0.8 m lanes)
- [x] Steering wheel and pedals: a setup screen learns each control, and the wheel sets the front wheels' angle directly. No force feedback. Only tried with a simulated wheel so far
- [ ] Put it online

Done when five people have driven it and want another go.

### Phase 3: bring your own car

- [ ] Upload a GLB, fix its scale and direction, reduce its triangle count in the browser
- [ ] Click the four wheel centres, fill in a short spec form with sensible defaults
- [ ] Share link, for cars and for tracks. Cars are unlisted by default and can be deleted
- [ ] Limits on file size and triangle count, and checks on every uploaded file

Done when a teammate gets their own car driving in under five minutes without help.

### Phase 4: the garage

- [ ] CV or EV, engine or motor, battery, tyres, exhaust, aero sliders
- [ ] Ghost laps

Done when no single build wins every event.

### Phase 5: kart

- [ ] Its own model: solid rear axle, no suspension, inside rear wheel lifts in corners
- [ ] One kart track

### Later

STEP import, Endurance with energy use, swappable bodywork, leaderboard with laps re-run on a server, live multiplayer.

## Open questions

- Where shared cars are stored. Not needed until Phase 3.
- Licence for the repo.
