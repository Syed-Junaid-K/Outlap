// Reads steering wheels and pedals.
//
// Every wheel numbers its axes and buttons differently, and browsers don't
// sort that out as they do for gamepads. So the player moves each control once
// and the game remembers which one it was and how far it went.
import type { Demand } from "./controls.ts";
import type { Store } from "./saved-list.ts";

/** The part of the browser's `Gamepad` that is used here. */
export interface Device {
  id: string;
  axes: readonly number[];
  buttons: readonly { value: number }[];
}

/** One control on the wheel or pedals, and its readings at either end. */
export interface Binding {
  /** Pedals can be plugged in separately, so each control names its device. */
  device: string;
  kind: "axis" | "button";
  index: number;
  /** Reading when let go. For steering, when straight. */
  rest: number;
  /** Reading when fully pressed. For steering, at full left lock. */
  end: number;
}

export type ButtonAction = "gearUp" | "gearDown" | "reset";
export type Action = "steer" | "throttle" | "brake" | ButtonAction;

export interface WheelSetup extends Partial<Record<Action, Binding>> {
  steer: Binding;
  throttle: Binding;
  brake: Binding;
}

const KEY = "outlap.wheel";
/** Share of a pedal's travel to ignore, because few rest at exactly nothing. */
const PEDAL_SLACK = 0.03;
/**
 * How far a control must move to count as meant. A wheel that turns 1080
 * degrees moves its axis by only 0.17 in a quarter turn.
 */
const MEANT = { steer: 0.06, other: 0.3 };

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** What a control reads now, or nothing if its device isn't there. */
function read(
  { device, kind, index }: Binding,
  devices: readonly Device[],
): number | undefined {
  const from = devices.find(({ id }) => id === device);
  return kind === "axis" ? from?.axes[index] : from?.buttons[index]?.value;
}

/** How far a control is from rest: 1 at its learned end, negative beyond rest. */
function travel(binding: Binding, devices: readonly Device[]): number {
  const { rest, end, kind } = binding;
  const value = read(binding, devices);
  if (value === undefined) return 0;
  // Browsers report 0 for an axis until it first moves. For a pedal that rests
  // at one end that would be half throttle, on a page nobody has touched yet.
  if (kind === "axis" && value === 0 && Math.abs(rest) > 0.5) return 0;
  // Adding 0 turns -0 into 0.
  return (value - rest) / (end - rest) + 0;
}

export function demandFromWheel(
  setup: WheelSetup,
  devices: readonly Device[],
): Demand {
  const pedal = (binding: Binding) =>
    clamp(
      (travel(binding, devices) - PEDAL_SLACK) / (1 - 2 * PEDAL_SLACK),
      0,
      1,
    );
  return {
    throttle: pedal(setup.throttle),
    brake: pedal(setup.brake),
    steer: clamp(travel(setup.steer, devices), -1, 1),
    keyboard: false,
    direct: true,
  };
}

export function pressedOnWheel(
  setup: WheelSetup,
  devices: readonly Device[],
): Set<ButtonAction> {
  return new Set(
    (["gearUp", "gearDown", "reset"] as const).filter((action) => {
      const binding = setup[action];
      return binding && travel(binding, devices) > 0.5;
    }),
  );
}

/** Learns which control does something, by watching it move and come back. */
export class Capture {
  readonly #action: Action;
  readonly #known: Partial<WheelSetup>;
  /** Every control that could be the one, with its furthest reading so far. */
  readonly #candidates: Binding[];

  /** `devices` is read with everything at rest. */
  constructor(
    action: Action,
    devices: readonly Device[],
    known: Partial<WheelSetup>,
  ) {
    this.#action = action;
    this.#known = known;
    const isPedal = action === "throttle" || action === "brake";
    this.#candidates = devices.flatMap(({ id: device, axes, buttons }) => [
      ...(isPedal || action === "steer" ? axes : []).map((rest, index) => ({
        device,
        kind: "axis" as const,
        index,
        rest,
        end: rest,
      })),
      ...(action === "steer" ? [] : buttons).map(({ value }, index) => ({
        device,
        kind: "button" as const,
        index,
        rest: value,
        end: value,
      })),
    ]);
  }

  /** Call often. Returns the control once it has moved and been let go. */
  see(devices: readonly Device[]): Binding | undefined {
    const least = this.#action === "steer" ? MEANT.steer : MEANT.other;
    let isHeld = false;
    const moved: Binding[] = [];
    for (const candidate of this.#candidates) {
      const { rest } = candidate;
      const value = read(candidate, devices);
      if (value === undefined || this.#isTaken(candidate, value)) continue;
      const size = Math.abs(value - rest);
      if (size > Math.abs(candidate.end - rest)) candidate.end = value;
      const furthest = Math.abs(candidate.end - rest);
      if (furthest < least) continue;
      moved.push(candidate);
      if (size > 0.3 * furthest) isHeld = true;
    }
    if (isHeld) return undefined;
    // Some pedals also press a button on the way down. The axis is the pedal.
    const axes = moved.filter(({ kind }) => kind === "axis");
    const reach = ({ rest, end }: Binding) => Math.abs(end - rest);
    return (axes.length > 0 ? axes : moved).sort(
      (a, b) => reach(b) - reach(a),
    )[0];
  }

  /**
   * Whether a control already does something else. Older pedal sets put the
   * throttle and brake on one axis, in opposite directions.
   */
  #isTaken({ device, kind, index }: Binding, value: number): boolean {
    return Object.entries(this.#known).some(
      ([action, other]) =>
        other.device === device &&
        other.kind === kind &&
        other.index === index &&
        (action === "steer" ||
          (value - other.rest) * (other.end - other.rest) > 0),
    );
  }
}

function isBinding(value: unknown): value is Binding {
  if (typeof value !== "object" || value === null) return false;
  const { device, kind, index, rest, end } = value as Partial<Binding>;
  return (
    typeof device === "string" &&
    (kind === "axis" || kind === "button") &&
    [index, rest, end].every(Number.isFinite) &&
    rest !== end
  );
}

/** The wheel set up earlier in this browser, if there is one. */
export function loadWheel(store: Store): WheelSetup | undefined {
  try {
    const setup = JSON.parse(store.getItem(KEY) ?? "null");
    const isWhole =
      [setup?.steer, setup?.throttle, setup?.brake].every(isBinding) &&
      Object.values(setup).every(isBinding);
    return isWhole ? setup : undefined;
  } catch {
    return undefined;
  }
}

/** Returns false if the browser refused to store it. */
export function saveWheel(store: Store, setup: WheelSetup | undefined) {
  try {
    store.setItem(KEY, JSON.stringify(setup ?? null));
    return true;
  } catch {
    return false;
  }
}

/** Every wheel, pedal set and gamepad the browser can see. */
export const connectedDevices = (): Gamepad[] =>
  navigator.getGamepads().filter((device) => device?.connected) as Gamepad[];
