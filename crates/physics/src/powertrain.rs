//! Engine or motor, down to the torque on the rear axle.

use crate::spec::Powertrain;

/// Drive is lost for this long during a gear change, s. A decent paddle shift.
pub const SHIFT_TIME: f64 = 0.1;

/// The rev limiter fades torque out over this last share of the speed range. A
/// hard cut would switch the drive on and off every step.
const LIMITER_BAND: f64 = 0.02;

impl Powertrain {
    pub fn gear_count(&self) -> u8 {
        match self {
            Self::Cv { gear_ratios, .. } => gear_ratios.len() as u8,
            Self::Ev { .. } => 1,
        }
    }

    /// Torque on the rear axle, N m. `axle_speed` is the average speed of the
    /// two rear wheels, rad/s.
    pub fn axle_torque(&self, throttle: f64, axle_speed: f64, gear: u8) -> f64 {
        match self {
            Self::Cv { torque_curve, gear_ratios, final_drive, efficiency } => {
                let ratio = gear_ratios[usize::from(gear) - 1] * final_drive;
                // Below the first point of the curve the engine would stall, so
                // the clutch slips and holds it there. That is the whole launch.
                let engine_speed = (axle_speed * ratio).max(torque_curve[0][0]);
                throttle * torque_at(torque_curve, engine_speed) * ratio * efficiency
            }
            Self::Ev { torque_curve, power_limit, gear_ratio, efficiency } => {
                // The rules measure power at the battery, before any losses.
                // power = torque * speed. Below 1 rad/s the limit means nothing.
                let motor_speed = (axle_speed * gear_ratio).max(1.0);
                let torque = torque_at(torque_curve, motor_speed).min(power_limit / motor_speed);
                throttle * torque * gear_ratio * efficiency
            }
        }
    }
}

fn torque_at(curve: &[[f64; 2]], speed: f64) -> f64 {
    let [first, last] = [curve[0], curve[curve.len() - 1]];
    let below_limit = (last[0] - speed) / (last[0] * LIMITER_BAND);
    let torque = if speed <= first[0] {
        first[1]
    } else {
        curve.windows(2).find(|pair| speed <= pair[1][0]).map_or(last[1], |pair| {
            let [from, to] = [pair[0], pair[1]];
            from[1] + (to[1] - from[1]) * (speed - from[0]) / (to[0] - from[0])
        })
    };
    torque * below_limit.clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CURVE: [[f64; 2]; 3] = [[100.0, 40.0], [200.0, 60.0], [1000.0, 50.0]];

    #[test]
    fn torque_is_read_off_straight_lines_between_points() {
        assert_eq!(torque_at(&CURVE, 0.0), 40.0);
        assert_eq!(torque_at(&CURVE, 150.0), 50.0);
        assert_eq!(torque_at(&CURVE, 600.0), 55.0);
    }

    #[test]
    fn torque_fades_to_nothing_at_the_last_point() {
        assert!((torque_at(&CURVE, 990.0) - 25.0).abs() < 0.1);
        assert_eq!(torque_at(&CURVE, 1000.0), 0.0);
        assert_eq!(torque_at(&CURVE, 5000.0), 0.0);
    }

    #[test]
    fn a_motor_gives_full_torque_until_the_battery_runs_out_of_power() {
        let ev = Powertrain::Ev {
            torque_curve: vec![[0.0, 200.0], [1000.0, 200.0]],
            power_limit: 80_000.0,
            gear_ratio: 4.0,
            efficiency: 0.9,
        };
        // Stationary: 200 N m * 4 * 0.9. At 800 rad/s the limit allows 100 N m.
        assert_eq!(ev.axle_torque(1.0, 0.0, 1), 720.0);
        assert_eq!(ev.axle_torque(1.0, 200.0, 1), 360.0);
        assert_eq!(ev.axle_torque(0.5, 200.0, 1), 180.0);
    }

    #[test]
    fn a_lower_gear_multiplies_torque_more() {
        let cv = Powertrain::Cv {
            torque_curve: vec![[100.0, 50.0], [1000.0, 50.0]],
            gear_ratios: vec![3.0, 1.5],
            final_drive: 2.0,
            efficiency: 1.0,
        };
        assert_eq!(cv.axle_torque(1.0, 50.0, 1), 300.0);
        assert_eq!(cv.axle_torque(1.0, 50.0, 2), 150.0);
    }
}
