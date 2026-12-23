// The three events, laid out to the Formula Student rules.
import { SKIDPAD } from "./skidpad.ts";
import { layOut, type Track } from "./track.ts";

const STAGING = 0.3;

// D 5: 75 m between the lines, with the car staged 0.30 m before the first.
const acceleration = layOut({ x: -5, y: 0 }, [
  { straight: 5 + STAGING },
  { straight: 75 },
  { straight: 40 },
]);

const ACCELERATION: Track = {
  id: "acceleration",
  name: "Acceleration",
  ...acceleration,
  timed: [[0, acceleration.gates.length - 1]],
  maySkip: 0,
  conePenalty: 2,
  offCoursePenalty: null,
  hints: ["75 m, flat out. The clock starts at the line.", ""],
};

// D 6: straights up to 80 m, slalom cones 7.5 to 12 m apart, hairpins at least
// 9 m across, at least 3 m wide, and under 1.5 km in all.
const autocross = layOut({ x: -5, y: 0 }, [
  { straight: 11 },
  { straight: 40 },
  { radius: 14, turn: -90 },
  { straight: 14 },
  { radius: 9, turn: 100 },
  { straight: 70, slalom: 10, width: 6 },
  // A hairpin, then a bend that tightens.
  { radius: 7, turn: 170 },
  { straight: 40 },
  { radius: 20, turn: -45 },
  { radius: 11, turn: -45 },
  { straight: 35 },
  { radius: 24, turn: 90 },
  // A chicane.
  { straight: 25 },
  { radius: 13, turn: 40 },
  { radius: 13, turn: -80 },
  { radius: 13, turn: 40 },
  { straight: 35 },
  { radius: 10, turn: 90 },
  { straight: 25 },
  { straight: 25 },
]);

const AUTOCROSS: Track = {
  id: "autocross",
  name: "Autocross",
  ...autocross,
  timed: [[0, autocross.gates.length - 1]],
  maySkip: 3,
  conePenalty: 2,
  offCoursePenalty: 10,
  hints: ["One lap. Weave between the orange cones on the way.", ""],
};

export const TRACKS: [Track, ...Track[]] = [SKIDPAD, ACCELERATION, AUTOCROSS];
