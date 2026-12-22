//! Engine or motor, down to the torque on the rear axle.

use crate::spec::Powertrain;

/// Drive is lost for this long during a gear change, s. A decent paddle shift.
pub const SHIFT_TIME: f64 = 0.1;

impl Powertrain {
    pub fn gear_count(&self) -> u8 {
        match self {
            Self::Cv { gear_ratios, .. } => gear_ratios.len() as u8,
            Self::Ev { .. } => 1,
        }
    }

    /// Engine or motor turns for each turn of the wheels.
    fn ratio(&self, gear: u8) -> f64 {
        match self {
            Self::Cv { gear_ratios, final_drive, .. } => {
                gear_ratios[usize::from(gear) - 1] * final_drive
            }
            Self::Ev { gear_ratio, .. } => *gear_ratio,
        }
    }

    /// Axle speed at the last point of the torque curve, rad/s. The drive never
    /// turns the wheels faster than this.
    pub fn axle_speed_limit(&self, gear: u8) -> f64 {
        let (Self::Cv { torque_curve, .. } | Self::Ev { torque_curve, .. }) = self;
        torque_curve[torque_curve.len() - 1][0] / self.ratio(gear)
    }

    /// Torque on the rear axle, N m. `axle_speed` is the average speed of the
    /// two rear wheels, rad/s. The rev limit is applied by the caller.
    pub fn axle_torque(&self, throttle: f64, axle_speed: f64, gear: u8) -> f64 {
        let ratio = self.ratio(gear);
        match self {
            Self::Cv { torque_curve, efficiency, .. } => {
                // Below the first point of the curve the engine would stall, so
                // the clutch slips and holds it there. That is the whole launch.
                let engine_speed = (axle_speed * ratio).max(torque_curve[0][0]);
                throttle * torque_at(torque_curve, engine_speed) * ratio * efficiency
            }
            Self::Ev { torque_curve, power_limit, efficiency, .. } => {
                // The rules measure power at the battery, before any losses.
                // power = torque * speed. Below 1 rad/s the limit means nothing.
                let motor_speed = (axle_speed * ratio).max(1.0);
                let torque = torque_at(torque_curve, motor_speed).min(power_limit / motor_speed);
                throttle * torque * ratio * efficiency
            }
        }
    }
}

/// Reads the curve along straight lines. Beyond either end it stays level.
fn torque_at(curve: &[[f64; 2]], speed: f64) -> f64 {
    if speed <= curve[0][0] {
        return curve[0][1];
    }
    curve.windows(2).find(|pair| speed <= pair[1][0]).map_or(curve[curve.len() - 1][1], |pair| {
        let [from, to] = [pair[0], pair[1]];
        from[1] + (to[1] - from[1]) * (speed - from[0]) / (to[0] - from[0])
    })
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
        assert_eq!(torque_at(&CURVE, 5000.0), 50.0);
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
        assert_eq!((cv.axle_speed_limit(1), cv.axle_speed_limit(2)), (1000.0 / 6.0, 1000.0 / 3.0));
    }
}
