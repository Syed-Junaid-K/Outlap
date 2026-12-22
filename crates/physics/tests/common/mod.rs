//! Scripted drivers shared by the physics tests. The targets describe what a
//! car can do in good hands, so the driver has to be a decent one.
#![allow(dead_code)] // Each test file uses a different part of this.

use outlap_physics::{Car, CarSpec, DT, Inputs, State};
use std::f64::consts::PI;

pub const EV: &str = include_str!("../../../../cars/reference-ev.json");
pub const CV: &str = include_str!("../../../../cars/reference-cv.json");

/// Radius of the skidpad driving line, m.
pub const SKIDPAD_RADIUS: f64 = 9.125;

/// The reference EV after `change`.
pub fn car(change: impl Fn(&mut CarSpec)) -> Car {
    let mut spec = CarSpec::from_json(EV).unwrap();
    change(&mut spec);
    Car::new(spec).unwrap()
}

pub fn speed(state: &State) -> f64 {
    length(state.velocity[0], state.velocity[1])
}

/// Angle from where the car points to where it is going, rad.
pub fn sideslip(state: &State) -> f64 {
    let travel = libm::atan2(state.velocity[1], state.velocity[0]);
    let angle = travel - state.heading;
    libm::atan2(libm::sin(angle), libm::cos(angle))
}

fn length(x: f64, y: f64) -> f64 {
    (x * x + y * y).sqrt()
}

/// Rolling straight along x at `speed`, wheels turning to match.
pub fn rolling(speed: f64, wheel_radius: f64) -> State {
    State { velocity: [speed, 0.0], wheel_speeds: [speed / wheel_radius; 4], ..State::default() }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Launch {
    /// Foot flat to the floor, wheels spinning.
    FlatOut,
    /// Throttle held at the slip where the tyres pull hardest.
    SlipControl,
}

/// Time from 0.30 m to 75.30 m from a standing start, s. The car is staged
/// 0.30 m behind the line, so it is already moving when the clock starts.
pub fn time_75m(car: &Car, launch: Launch) -> f64 {
    let mut state = State::default();
    let mut throttle: f64 = 1.0;
    let mut line_crossed_at = None;
    for step in 1..=(20.0 / DT) as u32 {
        if launch == Launch::SlipControl {
            let slip = state.wheels[2].slip_ratio.max(state.wheels[3].slip_ratio);
            throttle = (throttle + 0.5 * (0.12 - slip)).clamp(0.0, 1.0);
        }
        state = car.step(&state, &Inputs { throttle, gear: 1, ..Inputs::default() }, DT);
        let time = f64::from(step) * DT;
        if line_crossed_at.is_none() && state.position[0] >= 0.3 {
            line_crossed_at = Some(time);
        }
        if state.position[0] >= 75.3 {
            return time - line_crossed_at.unwrap();
        }
    }
    f64::INFINITY
}

pub struct CircleResult {
    /// Time for one lap at the highest speed held, s.
    pub lap_time: f64,
    /// Whether it ended by drifting out of the circle.
    pub ran_wide: bool,
    /// The furthest the car pointed away from where it was going, rad.
    pub most_sideslip: f64,
}

/// Drives a left-hand circle a little faster all the time until the car can no
/// longer stay within 0.25 m of it.
pub fn steady_circle(car: &Car, radius: f64) -> CircleResult {
    let start = (0.7 * 9.81 * radius).sqrt();
    let mut state = State {
        position: [radius, 0.0],
        heading: PI / 2.0,
        velocity: [0.0, start],
        yaw_rate: start / radius,
        wheel_speeds: [start / 0.23; 4],
        ..State::default()
    };
    let (mut target, mut best, mut ran_wide) = (start, 0.0_f64, false);
    let mut most_sideslip = 0.0_f64;
    let (mut throttle_trim, mut steer_trim) = (0.0_f64, 0.3_f64);
    for step in 0..(90.0 / DT) as u32 {
        target += 0.1 * DT;
        let distance = length(state.position[0], state.position[1]);
        let drift = (state.position[0] * state.velocity[0] + state.position[1] * state.velocity[1])
            / distance;
        let too_wide = distance - radius;
        let too_slow = target - speed(&state);

        throttle_trim = (throttle_trim + 0.5 * too_slow * DT).clamp(0.0, 1.0);
        steer_trim = (steer_trim + 0.3 * too_wide * DT).clamp(-1.0, 1.0);
        let inputs = Inputs {
            throttle: 0.5 * too_slow + throttle_trim,
            steer: steer_trim + 0.6 * too_wide + 0.35 * drift,
            brake: 0.0,
            gear: 1,
        };
        state = car.step(&state, &inputs, DT);

        // The first two seconds are for settling onto the circle.
        if f64::from(step) * DT < 2.0 {
            continue;
        }
        if too_wide.abs() > 0.25 || too_slow > 0.3 {
            ran_wide = too_wide > 0.25;
            break;
        }
        best = best.max(speed(&state));
        most_sideslip = most_sideslip.max(sideslip(&state).abs());
    }
    CircleResult { lap_time: 2.0 * PI * radius / best, ran_wide, most_sideslip }
}

/// A busy mix of inputs built from whole numbers, so every platform gets
/// exactly the same ones.
pub fn scripted_inputs(step: u32) -> Inputs {
    let wave = |period: u32| f64::from(step % period) / f64::from(period);
    Inputs {
        throttle: if step % 700 < 450 { wave(350) } else { 0.0 },
        brake: if step % 700 >= 550 { wave(150) } else { 0.0 },
        steer: 2.0 * wave(433) - 1.0,
        gear: (1 + step / 500 % 6) as u8,
    }
}
