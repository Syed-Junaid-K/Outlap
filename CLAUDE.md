# Outlap

A browser racing game where you upload the 3D model of your own Formula Student car or go-kart, set its specs, and drive it. The specs change how the car handles. Cars are shared with a link.

Read `PLAN.md` before starting any task. It holds the scope, the decisions already made, and what "done" means for each phase.

This is a public portfolio project. Someone reading the repo should be able to follow the code and the physics.

## Stack

- `crates/physics`: vehicle physics in plain Rust. No WASM, browser or rendering code in here, so it can be tested natively and reused on a server.
- `crates/wasm`: thin `wasm-bindgen` layer over `physics`.
- `web/`: Vite, TypeScript and Three.js. Rendering, input, UI.
- `assets/brand/`: logo and icon files. Use `road` as the main logo, `small` in menus, `icon` for the favicon.

## Rules

- Work only on the current phase in `PLAN.md`. If something from a later phase seems needed, ask first.
- `CarSpec` and `step()` are the contract between the physics and everything else. Don't change either without asking.
- Write the test before the physics it checks. Never loosen a test to make it pass. If a target looks wrong, say why and ask.
- SI units everywhere in the code (kg, m, s, N, W, rad). Convert only in the UI.
- The physics must be deterministic: fixed timestep, no clock reads, no unseeded randomness. Use the `libm` crate for trig and powers, because the standard library versions can give different results natively and in WASM.
- Comment the physics with the reason and the formula, not a restatement of the code.
- Don't commit tyre data from the FSAE Tire Test Consortium. It is licensed. Use our own generic curves.
- Don't add a dependency without saying what it is for.
- Commit in small steps with messages that explain the change.

## Finishing a task

1. Run the tests, the Rust and TypeScript linters, and a production build.
2. Update `PLAN.md` if a decision was made or a phase item was completed.
3. Say in plain words what changed and what to try by hand. Handling can only be judged by driving, so list what to feel for.

At the end of each phase, have a read-only subagent with fresh context review the whole phase before calling it done.

## Commands

Once: install Rust through rustup and Node 22.18 or newer, then run `cargo install wasm-bindgen-cli --version 0.2.130 --locked`. That version has to match `wasm-bindgen` in `crates/wasm/Cargo.toml`.

From the top folder:

- Test the physics: `cargo test --workspace`
- Lint the Rust: `cargo fmt --check` and `cargo clippy --workspace --all-targets -- -D warnings`

From `web/`:

- Install: `npm install`
- Dev server: `npm run dev`
- Production build: `npm run build`. This also rebuilds the WASM.
- Lint: `npm run lint`. `npm run format` fixes what it can.
- Test: `npm test`. Build first, because the tests load the built WASM.
