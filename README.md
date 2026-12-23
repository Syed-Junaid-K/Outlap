<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/outlap-road-dark.svg">
    <img src="assets/brand/outlap-road-light.svg" alt="Outlap" width="320">
  </picture>
</h1>

[![CI](https://github.com/Syed-Junaid-K/Outlap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Syed-Junaid-K/Outlap/actions/workflows/ci.yml)

Outlap is a browser racing game for Formula Student cars and go-karts. The aim is that you upload the 3D model of your own car, set its specs, and send someone a link so they can drive it. The specs change how the car handles.

**What works today:** a plain box car on a timed skidpad, acceleration run and autocross, driven with a keyboard, gamepad or steering wheel. You can also draw your own track or load one from a cone file. A settings page lets you change every value in the car's spec and save your own setups in the browser.

**What is only planned:** uploading your own model, share links and a separate kart model. [PLAN.md](PLAN.md) has the roadmap and the reasons behind each decision.

![The box car turning left on the skidpad between blue and yellow cones. A panel shows 36 km/h, 1.12 g of cornering, and the load and slip at each wheel, with the right-hand tyres carrying most of the load.](docs/driving.png)

## Run it

You need [Rust through rustup](https://rustup.rs), [Node](https://nodejs.org) 22.18 or newer, and a browser with WebGL. Then, once:

```sh
cargo install wasm-bindgen-cli --version 0.2.130 --locked
```

That version has to match the one in `crates/wasm/Cargo.toml`. From the top folder of the repo:

```sh
cd web
npm install
npm run dev
```

Open http://localhost:5173. The first start takes longer because it compiles the physics to WASM.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Throttle | Up or W | Right trigger |
| Brake | Down or S | Left trigger |
| Steer | Left and Right, or A and D | Left stick |
| Gear up, gear down | E, Q | Right bumper, left bumper |
| Reset the car | R | Y (the top button) |

The default car is electric and has one gear. Switch to combustion in the settings to use the gearbox.

Holding a steering key turns the front wheels to the angle where they grip best. Letting go points them the way the car is moving, which helps to catch a slide. Sticks work the same way.

For a steering wheel, press "Set up a steering wheel" and move each control once. A wheel gets no steering help and has no force feedback. So far this has only been tried with a simulated wheel, not a real one.

## Bring your own track

**Draw it.** Press "Draw a track" and click from corner to corner. The game rounds the corners, puts out the cones, and says what a real event wouldn't allow. Click the first corner again to make a loop, or click a straight to put a slalom on it.

**Load a cone file.** Press "Load cone file" and choose a CSV from the FSDS or EUFS driverless simulators, or write one yourself. Positions are in metres:

```text
tag,x,y,direction
car_start,0,0,0
big_orange,6,2
big_orange,6,-2
blue,10,2
yellow,10,-2
```

Blue cones go on the left, yellow on the right, and big orange ones at the start line. The file has no route in it, so the game follows the gaps between the blue and yellow cones. Tracks that cross themselves can't be loaded.

## How the physics works

The car is a rigid body on flat ground, with four wheels that each spin on their own. It is written from scratch in Rust, without a physics engine.

**Tyres.** Force rises with slip to a peak, then falls to 80% of it in a long slide. The curve is a simplified Magic Formula:

```text
F = μ(N) · N · sin(C · atan(B · s / 0.13))

μ(N) = 1.4 · (1 − 0.12) ^ ((N − 750) / 750)
```

`N` is the load on the tyre in newtons and `s` is its slip: sliding speed divided by rolling speed. The peak is at 13% wheelspin or a slip angle of 7.4°. `B` and `C` set the shape of the curve. The 1.4 and 0.12 are the default car's values.

Slip along the wheel and across it are combined first, and the force points straight against the sliding. Braking in a corner therefore uses up cornering grip.

**Why grip falls with load.** Pressing rubber harder onto the road doesn't increase the real contact area in proportion, so each extra newton of load adds less grip. Two tyres carrying 750 N each can give 2100 N of force. Move 500 N from one to the other, as a corner does, and the pair gives 1988 N, about 5% less. This is why mass, track width and centre of gravity height matter in corners.

**Weight transfer.** Load moves to the rear under power, to the front under braking and to the outside in corners, with a short lag. Front roll stiffness sets each axle's share of the sideways part, which decides whether the car pushes wide or slides at the rear. There is no suspension travel.

**Air.** Drag and downforce grow with the square of speed. Downforce loads the tyres without adding mass.

**Drivetrain.** An electric motor follows a torque curve up to the battery's power limit. An engine has a torque curve and a gearbox. Both drive the rear wheels through a differential that can move a set share of the torque from the faster wheel to the slower one.

**Same inputs, same result.** The physics always moves in steps of 1/240 s, whatever the frame rate. It reads no clock and uses no random numbers. Trig and powers come from the `libm` crate, because the standard library versions can differ between platforms. [A test](web/test/same-bits.test.ts) drives for 30 s in native Rust and in WASM, and checks once a second that the whole state matches bit for bit. CI runs it on x86 and ARM. This is what will let a server re-run a lap to check its time later on.

Camber, tyre temperature, tyre wear and engine braking are left out for now. The tyre numbers are generic ones for a small slick, not measured data.

## How it measures up

| Test | Target | Result | Difference |
|---|---|---|---|
| 75 m from a standing start | about 3.8 s | 3.90 s | +2.5% |
| One skidpad lap, 9.125 m radius | about 5.15 s | 5.42 s | +5.2% |

The targets come from a rough hand model, not from a real car, so they are only a sanity check. Both results are a little slow because the hand model leaves out the inertia of the wheels and the drag of steered tyres. The 75 m time holds the throttle at the best slip. Flat out, the wheels spin and it takes 4.13 s.

The frame rate has been measured on one laptop with Intel UHD graphics: 144 fps at 1280x800.

## Find your way around

- `crates/physics`: the car, in plain Rust. Start with [car.rs](crates/physics/src/car.rs) and [tyre.rs](crates/physics/src/tyre.rs).
- `crates/wasm`: a thin layer that lets the browser call the physics.
- `web`: drawing, input, tracks, timing and the settings page, in TypeScript and Three.js.
- `cars`: the specs of the two default cars, one electric and one combustion.

To test the physics, from the top folder:

```sh
cargo test --workspace
```

To test the web side, from `web`. Build first, because the tests load the built WASM:

```sh
npm run build
npm test
```
