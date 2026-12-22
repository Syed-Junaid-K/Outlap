//! Behaviour the car needs in order to be driveable, beyond the timed targets.

mod common;

use common::{
    CV, EV, SKIDPAD_RADIUS, car, rolling, scripted_inputs, sideslip, speed, steady_circle,
};
use outlap_physics::{Car, CarSpec, DT, Inputs, Powertrain, State};

fn drive(car: &Car, state: State, inputs: Inputs, seconds: f64) -> State {
    (0..(seconds / DT) as u32).fold(state, |state, _| car.step(&state, &inputs, DT))
}

#[test]
fn steers_left_for_positive_steer_and_mirrors_exactly() {
    let car = Car::from_json(EV).unwrap();
    let turn = |steer| drive(&car, rolling(10.0, 0.23), Inputs { steer, ..Inputs::default() }, 1.0);
    let (left, right) = (turn(0.3), turn(-0.3));
    assert!(left.position[1] > 0.5 && left.yaw_rate > 0.0);
    assert!((left.position[1] + right.position[1]).abs() < 1e-9);
    assert!((left.yaw_rate + right.yaw_rate).abs() < 1e-9);
}

#[test]
fn cornering_loads_the_outside_wheels_and_braking_the_front() {
    let car = Car::from_json(EV).unwrap();
    let start = rolling(12.0, 0.23);
    let left = drive(&car, start, Inputs { steer: 0.2, ..Inputs::default() }, 0.5).wheels;
    assert!(left[1].load > left[0].load + 200.0 && left[3].load > left[2].load + 200.0);

    let braking = drive(&car, start, Inputs { brake: 0.4, ..Inputs::default() }, 0.3).wheels;
    let coasting = drive(&car, start, Inputs::default(), 0.3).wheels;
    assert!(braking[0].load > coasting[0].load + 50.0);
    assert!(braking[2].load < coasting[2].load - 50.0);
}

#[test]
fn pushes_wide_at_the_limit_instead_of_spinning() {
    let car = Car::from_json(EV).unwrap();
    for radius in [SKIDPAD_RADIUS, 30.0] {
        let result = steady_circle(&car, radius);
        assert!(result.ran_wide, "did not run wide on a {radius} m circle");
        // Six degrees. A spin would pass through every angle.
        assert!(result.most_sideslip < 0.105, "{} rad", result.most_sideslip);
    }
}

/// The settings page tells players what these do, so they had better do it.
#[test]
fn balance_settings_work_the_way_the_settings_page_says() {
    let lap =
        |radius: f64, change: &dyn Fn(&mut CarSpec)| steady_circle(&car(change), radius).lap_time;
    // "More makes the car push wide." This car already pushes, so it gets slower.
    let stiffness =
        |share: f64| lap(SKIDPAD_RADIUS, &|spec| spec.chassis.front_roll_stiffness = share);
    assert!(stiffness(0.65) > stiffness(0.5) && stiffness(0.5) > stiffness(0.4));

    let downforce = |area: f64| lap(30.0, &|spec| spec.aero.downforce_area = area);
    assert!(downforce(0.0) > downforce(2.0) && downforce(2.0) > downforce(4.0));

    // Moving downforce to the front helps a car that pushes wide.
    let front_downforce = |share: f64| lap(30.0, &|spec| spec.aero.front_downforce = share);
    assert!(front_downforce(0.35) > front_downforce(0.55));

    // "Resistance to spinning": more of it means a slower turn-in.
    let turn_in = |inertia: f64| {
        let car = car(|spec| spec.chassis.yaw_inertia = Some(inertia));
        drive(&car, rolling(12.0, 0.23), Inputs { steer: 0.3, ..Inputs::default() }, 0.1).yaw_rate
    };
    assert!(turn_in(90.0) > turn_in(134.0) && turn_in(134.0) > turn_in(250.0));
}

#[test]
fn a_slide_can_be_caught() {
    let car = Car::from_json(EV).unwrap();
    // Provoke it: a corner at 10 m/s, then too much throttle until the tail is out.
    let mut state = drive(
        &car,
        rolling(10.0, 0.23),
        Inputs { steer: 0.45, throttle: 0.15, ..Inputs::default() },
        0.7,
    );
    let kick = Inputs { steer: 0.45, throttle: 1.0, ..Inputs::default() };
    let mut time = 0.0;
    while sideslip(&state) > -0.25 {
        state = car.step(&state, &kick, DT);
        time += DT;
        assert!(time < 3.0, "full throttle in a corner should make the rear slide");
    }
    // Catch it: ease off and point the front wheels where the car is going.
    let mut worst: f64 = 0.0;
    for _ in 0..(2.5 / DT) as u32 {
        let steer = sideslip(&state) / 0.5;
        state = car.step(&state, &Inputs { steer, throttle: 0.1, ..Inputs::default() }, DT);
        worst = worst.max(sideslip(&state).abs());
    }
    assert!(worst < 0.8, "went {:.0} degrees sideways", worst.to_degrees());
    assert!(sideslip(&state).abs() < 0.03, "still sideways");
    assert!(state.yaw_rate.abs() < 0.15, "still turning at {} rad/s", state.yaw_rate);
    assert!(speed(&state) > 3.0, "should still be moving");
}

#[test]
fn brakes_to_a_dead_stop_without_shaking() {
    let car = Car::from_json(EV).unwrap();
    // Locked wheels and some steering, so the car is sliding as it stops.
    let inputs = Inputs { brake: 1.0, steer: 0.8, ..Inputs::default() };
    let mut state = rolling(15.0, 0.23);
    state.yaw_rate = 2.0;
    let mut turned_back = 0;
    for _ in 0..(5.0 / DT) as u32 {
        let next = car.step(&state, &inputs, DT);
        if next.yaw_rate * state.yaw_rate < 0.0 {
            turned_back += 1;
        }
        state = next;
    }
    assert_eq!(state.velocity, [0.0; 2]);
    assert_eq!(state.yaw_rate, 0.0);
    assert_eq!(state.wheel_speeds, [0.0; 4]);
    assert!(turned_back <= 2, "changed turning direction {turned_back} times");
}

#[test]
fn full_brakes_lock_the_front_wheels_first() {
    let car = Car::from_json(EV).unwrap();
    let mut state = rolling(20.0, 0.23);
    let mut brake = 0.0;
    while state.wheel_speeds[0] > 0.0 && state.wheel_speeds[2] > 0.0 {
        brake += DT;
        assert!(brake < 1.0, "full brakes should lock a wheel");
        state = car.step(&state, &Inputs { brake, ..Inputs::default() }, DT);
    }
    assert_eq!(state.wheel_speeds[0], 0.0);
    assert!(state.wheel_speeds[2] > 10.0);
}

/// The most force the tyres could give together with these loads, N.
fn grip_limit(state: &State) -> f64 {
    let grip = |load: f64| 1.4 * libm::pow(0.88, (load - 750.0) / 750.0) * load;
    state.wheels.iter().map(|wheel| grip(wheel.load)).sum()
}

#[test]
fn tyres_never_push_harder_than_their_grip() {
    let car = Car::from_json(EV).unwrap();
    let mut state = State::default();
    for step in 0..9600 {
        state = car.step(&state, &scripted_inputs(step), DT);
        let [forward, left] = state.acceleration;
        let total = 300.0 * (forward * forward + left * left).sqrt();
        let drag = 0.5 * 1.2 * 1.2 * speed(&state) * speed(&state);
        assert!(total <= grip_limit(&state) + 1.01 * drag + 1e-6, "step {step}: {total} N");
    }
}

#[test]
fn wheel_loads_add_up_even_when_a_wheel_lifts() {
    // Tall and narrow, so it lifts wheels easily.
    let car = car(|spec| {
        spec.chassis.cg_height = 0.6;
        spec.chassis.track_front = 1.0;
        spec.chassis.track_rear = 0.9;
    });
    let mut state = State::default();
    let mut lifted = false;
    for step in 0..9600 {
        let before = state;
        state = car.step(&state, &scripted_inputs(step), DT);
        let loads = state.wheels.map(|wheel| wheel.load);
        assert!(loads.iter().all(|load| *load >= 0.0), "step {step}: {loads:?}");
        lifted |= loads.contains(&0.0);
        // Weight plus downforce, which can only have changed a little in a step.
        let total: f64 = loads.iter().sum();
        let highest = speed(&before).max(speed(&state));
        assert!(total >= 300.0 * 9.81 - 1e-6);
        assert!(total <= 300.0 * 9.81 + 0.5 * 1.2 * 2.0 * highest * highest * 1.01 + 1e-6);
    }
    assert!(lifted, "this car should lift a wheel");
}

#[test]
fn wheel_spin_settles_without_chattering() {
    // The case that breaks a simple integrator: a light wheel at moderate speed.
    let car = Car::from_json(EV).unwrap();
    for start in [0.5, 2.0, 5.0, 10.0] {
        let mut state = rolling(start, 0.23);
        let mut flips = 0;
        for _ in 0..480 {
            let next = car.step(&state, &Inputs { throttle: 0.1, ..Inputs::default() }, DT);
            if next.wheels[2].slip_ratio * state.wheels[2].slip_ratio < 0.0 {
                flips += 1;
            }
            state = next;
        }
        assert!(flips <= 1, "slip changed sign {flips} times from {start} m/s");
    }
}

#[test]
fn top_speed_on_the_rev_limit_is_steady() {
    let car = Car::from_json(EV).unwrap();
    let flat_out = Inputs { throttle: 1.0, ..Inputs::default() };
    let mut state = drive(&car, rolling(35.0, 0.23), flat_out, 15.0);
    let before = speed(&state);
    for _ in 0..240 {
        state = car.step(&state, &flat_out, DT);
        assert!(state.acceleration[0].abs() < 0.05, "hunting: {:?}", state.acceleration);
    }
    // 680.68 rad/s at the motor, 3.9 to 1, 0.23 m wheels.
    assert!(before > 0.95 * 40.2 && before <= 40.2, "{before} m/s");
}

/// Short gearing makes the limiter act on the wheels much harder.
#[test]
fn the_rev_limiter_is_steady_with_any_gearing() {
    for (json, ratio) in [(EV, 3.9), (EV, 10.0), (EV, 50.0), (CV, 7.3), (CV, 12.0), (CV, 30.0)] {
        for friction in [0.1, 1.4] {
            let mut spec = CarSpec::from_json(json).unwrap();
            spec.tyres.friction = friction;
            match &mut spec.powertrain {
                Powertrain::Ev { gear_ratio, .. } => *gear_ratio = ratio,
                Powertrain::Cv { final_drive, .. } => *final_drive = ratio,
            }
            let car = Car::new(spec).unwrap();
            let flat_out = Inputs { throttle: 1.0, ..Inputs::default() };
            let mut state = drive(&car, State::default(), flat_out, 20.0);
            let (mut slowest, mut fastest) = (f64::MAX, 0.0_f64);
            for _ in 0..240 {
                state = car.step(&state, &flat_out, DT);
                let axle = (state.wheel_speeds[2] + state.wheel_speeds[3]) / 2.0;
                (slowest, fastest) = (slowest.min(axle), fastest.max(axle));
            }
            let wobble = fastest / slowest - 1.0;
            assert!(wobble < 0.005, "gearing {ratio}, friction {friction}: {wobble:.4}");
        }
    }
}

#[test]
fn wheel_power_is_the_battery_limit_times_efficiency() {
    let mut spec = CarSpec::from_json(EV).unwrap();
    spec.aero.drag_area = 0.0;
    // Enough grip that the battery is the limit, not the tyres.
    spec.tyres.friction = 3.0;
    let car = Car::new(spec).unwrap();
    let flat_out = Inputs { throttle: 1.0, ..Inputs::default() };
    let before = drive(&car, rolling(30.0, 0.23), flat_out, 0.5);
    let after = drive(&car, before, flat_out, 0.1);

    // Follow the energy: into the car, into spinning the wheels, and lost to
    // rolling resistance and to the rear tyres slipping.
    let body = |state: &State| 0.5 * 300.0 * speed(state) * speed(state);
    let spin = |state: &State| state.wheel_speeds.iter().map(|w| 0.5 * 0.2 * w * w).sum::<f64>();
    let into_car = (body(&after) - body(&before)) / 0.1;
    let into_wheels = (spin(&after) - spin(&before)) / 0.1;
    let load: f64 = after.wheels.iter().map(|wheel| wheel.load).sum();
    let rolling_loss = 0.015 * load * (speed(&before) + speed(&after)) / 2.0;
    let slip = after.wheels[2].slip_ratio;
    let slip_loss = into_car * slip / (1.0 - slip);

    let total = into_car + into_wheels + rolling_loss + slip_loss;
    assert!((total / 72_000.0 - 1.0).abs() < 0.01, "{total} W, not 72 kW");
}

#[test]
fn a_gear_change_cuts_drive_once_and_then_finishes() {
    let car = Car::from_json(CV).unwrap();
    let mut state = drive(&car, rolling(12.0, 0.23), Inputs { gear: 1, ..Inputs::default() }, 0.1);
    let second = Inputs { throttle: 1.0, gear: 2, ..Inputs::default() };
    state = car.step(&state, &second, DT);
    assert_eq!(state.gear, 2);
    assert!(state.shift_timer > 0.0);
    assert!(state.acceleration[0] < 0.0, "no drive during the change");

    // Still asking for second is not another change.
    state = drive(&car, state, second, 0.5);
    assert_eq!((state.gear, state.shift_timer), (2, 0.0));
    assert!(state.acceleration[0] > 3.0);
}

#[test]
fn a_gear_that_does_not_exist_becomes_the_nearest_one() {
    let car = Car::from_json(CV).unwrap();
    let ask = |gear| drive(&car, State::default(), Inputs { gear, ..Inputs::default() }, 0.5).gear;
    assert_eq!((ask(0), ask(3), ask(200)), (1, 3, 6));
}

#[test]
fn the_combustion_car_pulls_away_from_rest() {
    let car = Car::from_json(CV).unwrap();
    let inputs = Inputs { throttle: 1.0, gear: 1, ..Inputs::default() };
    assert!(speed(&drive(&car, State::default(), inputs, 2.0)) > 10.0);
}

#[test]
fn bad_inputs_are_made_safe() {
    let car = Car::from_json(EV).unwrap();
    let wild = Inputs { throttle: f64::NAN, brake: -5.0, steer: f64::INFINITY, gear: 0 };
    let state = drive(&car, rolling(10.0, 0.23), wild, 1.0);
    assert!(state.position.iter().chain(&state.velocity).all(|value| value.is_finite()));
}

/// Anything the settings page accepts has to be safe to drive, however silly.
#[test]
fn a_spec_with_one_extreme_value_is_safe_to_drive() {
    let cases = (0..20).flat_map(|i| [(1 << i, 0), (1 << i, u32::MAX)]);
    check_extreme_specs(cases);
}

#[test]
fn a_spec_of_nothing_but_extremes_is_safe_to_drive() {
    // Multiplying by a big odd number scatters the bits, for a spread of mixes.
    let cases = (0..200_u32).map(|i| (u32::MAX, i.wrapping_mul(2_654_435_761)));
    check_extreme_specs(cases);
}

/// Bit i of `used` says whether value i is changed, and bit i of `high` whether
/// it goes to the top of its range or the bottom.
fn check_extreme_specs(cases: impl Iterator<Item = (u32, u32)>) {
    type Change = fn(&mut CarSpec, bool);
    let pick = |high: bool, min: f64, max: f64| if high { max } else { min };
    let changes: [(&str, Change); 20] = [
        ("mass", |s, h| s.chassis.mass = if h { 2000.0 } else { 50.0 }),
        ("wheelbase", |s, h| s.chassis.wheelbase = if h { 5.0 } else { 0.5 }),
        ("track_front", |s, h| s.chassis.track_front = if h { 3.0 } else { 0.4 }),
        ("track_rear", |s, h| s.chassis.track_rear = if h { 3.0 } else { 0.4 }),
        ("cg_height", |s, h| s.chassis.cg_height = if h { 1.5 } else { 0.05 }),
        ("front_weight", |s, h| s.chassis.front_weight = if h { 0.9 } else { 0.1 }),
        ("front_roll", |s, h| s.chassis.front_roll_stiffness = f64::from(u8::from(h))),
        ("yaw_inertia", |s, h| s.chassis.yaw_inertia = Some(if h { 400.0 } else { 41.0 })),
        ("radius", |s, h| s.tyres.radius = if h { 0.6 } else { 0.1 }),
        ("friction", |s, h| s.tyres.friction = if h { 3.0 } else { 0.1 }),
        ("load_sensitivity", |s, h| s.tyres.load_sensitivity = if h { 0.3 } else { 0.0 }),
        ("drag_area", |s, h| s.aero.drag_area = if h { 10.0 } else { 0.0 }),
        ("downforce_area", |s, h| s.aero.downforce_area = if h { 20.0 } else { 0.0 }),
        ("max_force", |s, h| s.brakes.max_force = if h { 50_000.0 } else { 0.0 }),
        ("max_angle", |s, h| s.steering.max_angle = if h { 1.2 } else { 0.05 }),
        ("lock", |s, h| s.differential.lock = f64::from(u8::from(h))),
        ("gearing", |s, h| match &mut s.powertrain {
            Powertrain::Ev { gear_ratio, power_limit, .. } => {
                (*gear_ratio, *power_limit) = if h { (50.0, 1e6) } else { (0.5, 100.0) };
            }
            Powertrain::Cv { gear_ratios, final_drive, .. } => {
                *final_drive = if h { 30.0 } else { 0.5 };
                *gear_ratios = if h { vec![30.0] } else { vec![0.2; 10] };
            }
        }),
        ("front_downforce", |s, h| s.aero.front_downforce = f64::from(u8::from(h))),
        ("efficiency", |s, h| match &mut s.powertrain {
            Powertrain::Ev { efficiency, .. } | Powertrain::Cv { efficiency, .. } => {
                *efficiency = if h { 1.0 } else { 0.1 };
            }
        }),
        ("torque_curve", |s, h| match &mut s.powertrain {
            Powertrain::Ev { torque_curve, .. } | Powertrain::Cv { torque_curve, .. } => {
                *torque_curve = if h {
                    vec![[0.0, 5000.0], [5000.0, 5000.0]]
                } else {
                    vec![[0.0, 0.0], [0.001, 0.0]]
                };
            }
        }),
    ];
    let both = cases.flat_map(|(used, high)| [(EV, used, high), (CV, used, high)]);
    for (json, used, high) in both {
        let mut spec = CarSpec::from_json(json).unwrap();
        for (i, (_, change)) in changes.iter().enumerate() {
            if used >> i & 1 == 1 {
                change(&mut spec, high >> i & 1 == 1);
            }
        }
        if used == u32::MAX {
            // The allowed yaw inertia depends on the size of the car.
            let c = &spec.chassis;
            let share = pick(high >> 7 & 1 == 1, 0.31, 2.9) * 0.75;
            let yaw = share * c.mass * c.wheelbase * c.wheelbase;
            spec.chassis.yaw_inertia = Some(yaw * c.front_weight * (1.0 - c.front_weight));
            if spec.check().is_err() {
                spec.chassis.yaw_inertia = None;
            }
        }
        let car = Car::new(spec).unwrap();
        let mut state = State::default();
        for step in 0..1200 {
            state = car.step(&state, &scripted_inputs(step), DT);
        }
        let spin = state.wheel_speeds.iter().fold(0.0_f64, |most, w| most.max(w.abs()));
        assert!(speed(&state) < 300.0 && spin < 20_000.0, "{used:b} {high:b}: {state:?}");
        assert!(state.yaw_rate.abs() < 60.0, "{used:b} {high:b}: {state:?}");

        // And it still stops dead, whatever the numbers.
        if car_can_stop(high, used) {
            let stopped = drive(&car, state, Inputs { brake: 1.0, ..Inputs::default() }, 60.0);
            assert_eq!(speed(&stopped), 0.0, "{used:b} {high:b}: {stopped:?}");
            assert_eq!(stopped.yaw_rate, 0.0, "{used:b} {high:b}");
        }
    }
}

/// A car with no brakes or hardly any grip takes too long to stop to wait for.
fn car_can_stop(high: u32, used: u32) -> bool {
    let set_low = |i: u32| used >> i & 1 == 1 && high >> i & 1 == 0;
    !set_low(9) && !set_low(13)
}
