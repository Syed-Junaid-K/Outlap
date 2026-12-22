//! The targets in PLAN.md. They come from a rough hand model, so they allow 8%.

mod common;

use common::{EV, Launch, SKIDPAD_RADIUS, car, scripted_inputs, steady_circle, time_75m};
use outlap_physics::{Car, DT, Inputs, State};

fn assert_within_8_percent(name: &str, actual: f64, target: f64) {
    let error = 100.0 * (actual / target - 1.0);
    println!("{name}: {actual:.3} s, target {target} s ({error:+.1}%)");
    assert!(error.abs() <= 8.0, "{name}: {actual:.3} s is {error:+.1}% from {target} s");
}

#[test]
fn covers_75_m_in_about_3_8_s() {
    let car = Car::from_json(EV).unwrap();
    assert_within_8_percent("75 m", time_75m(&car, Launch::SlipControl), 3.8);
}

#[test]
fn laps_the_skidpad_in_about_5_15_s() {
    let car = Car::from_json(EV).unwrap();
    assert_within_8_percent("skidpad", steady_circle(&car, SKIDPAD_RADIUS).lap_time, 5.15);
}

#[test]
fn thirty_kg_more_is_slower_at_both() {
    let light = car(|_| ());
    let heavy = car(|spec| spec.chassis.mass += 30.0);
    for launch in [Launch::SlipControl, Launch::FlatOut] {
        assert!(time_75m(&heavy, launch) > time_75m(&light, launch));
    }
    let lap = |car| steady_circle(car, SKIDPAD_RADIUS).lap_time;
    assert!(lap(&heavy) > lap(&light));
}

#[test]
fn less_mass_is_never_slower_in_a_straight_line() {
    for launch in [Launch::SlipControl, Launch::FlatOut] {
        let times: Vec<f64> = (0..=10)
            .map(|i| time_75m(&car(|spec| spec.chassis.mass = 200.0 + 20.0 * f64::from(i)), launch))
            .collect();
        assert!(times.is_sorted() && times[10].is_finite(), "{times:.3?}");
    }
}

#[test]
fn same_inputs_give_the_same_bits() {
    let car = Car::from_json(EV).unwrap();
    let run = || {
        let mut state = State::default();
        for step in 0..4800 {
            state = car.step(&state, &scripted_inputs(step), DT);
        }
        // Debug prints the shortest text that reads back to the same f64, and
        // shows -0.0 as different from 0.0, so equal text means equal bits.
        format!("{state:?}")
    };
    let first = run();
    assert_eq!(first, run());
    assert_ne!(first, format!("{:?}", State::default()), "the car should have moved");
}

#[test]
fn a_car_at_rest_stays_exactly_at_rest() {
    let car = Car::from_json(EV).unwrap();
    let mut state = State::default();
    for _ in 0..2400 {
        state = car.step(&state, &Inputs::default(), DT);
        assert_eq!(state.position, [0.0; 2]);
        assert_eq!(state.velocity, [0.0; 2]);
        assert_eq!((state.heading, state.yaw_rate), (0.0, 0.0));
        assert_eq!(state.wheel_speeds, [0.0; 4]);
    }
    // Standing still, the wheels carry the weight, 45% of it at the front.
    let front = 0.45 * 300.0 * 9.81 / 2.0;
    let rear = 0.55 * 300.0 * 9.81 / 2.0;
    for (wheel, expected) in state.wheels.iter().zip([front, front, rear, rear]) {
        assert!((wheel.load - expected).abs() < 1e-9, "{} N, not {expected} N", wheel.load);
    }
}
