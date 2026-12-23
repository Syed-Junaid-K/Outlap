import type { Demand } from "./controls.ts";
import {
  type ButtonAction,
  connectedDevices,
  demandFromWheel,
  pressedOnWheel,
  type WheelSetup,
} from "./wheel.ts";

const KEYS = {
  throttle: ["ArrowUp", "KeyW"],
  brake: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
};
const DRIVING_KEYS = new Set(Object.values(KEYS).flat());

/** Button numbers in the browser's standard gamepad layout. */
const PAD = { brake: 6, throttle: 7, gearDown: 4, gearUp: 5, reset: 3 };
/** Worn sticks rest a little off centre. */
const DEAD_ZONE = 0.08;

export function demandFromKeys(held: ReadonlySet<string>): Demand {
  const pressed = (codes: string[]) =>
    codes.some((code) => held.has(code)) ? 1 : 0;
  return {
    throttle: pressed(KEYS.throttle),
    brake: pressed(KEYS.brake),
    steer: pressed(KEYS.left) - pressed(KEYS.right),
    keyboard: true,
  };
}

interface Pad {
  axes: readonly number[];
  buttons: readonly { value: number }[];
}

export function demandFromPad({ axes, buttons }: Pad): Demand {
  const stick = axes[0] ?? 0;
  const pushed = Math.max(0, Math.abs(stick) - DEAD_ZONE) / (1 - DEAD_ZONE);
  return {
    throttle: buttons[PAD.throttle]?.value ?? 0,
    brake: buttons[PAD.brake]?.value ?? 0,
    // Sticks count right as positive, the physics left. The curve makes small
    // corrections easier.
    steer: pushed === 0 ? 0 : -Math.sign(stick) * pushed ** 1.5,
    keyboard: false,
  };
}

interface Actions {
  reset(): void;
  /** Changes gear by one, up or down. */
  shift(by: 1 | -1): void;
}

/** Listens to the keyboard and polls the wheel or gamepad. */
export class Input {
  /** The wheel the player has set up. It comes before a gamepad. */
  wheel: WheelSetup | undefined;
  readonly #held = new Set<string>();
  readonly #actions: Actions;
  #buttonsHeld = new Set<ButtonAction>();

  /** `isPaused` stops the keys driving while the player types in settings. */
  constructor(actions: Actions, isPaused: () => boolean) {
    this.#actions = actions;
    addEventListener("keydown", (event) => {
      if (isPaused() || event.ctrlKey || event.metaKey || event.altKey) return;
      if (DRIVING_KEYS.has(event.code)) {
        this.#held.add(event.code);
        // Otherwise the arrow keys would also scroll the panel.
        event.preventDefault();
      } else if (!event.repeat) {
        if (event.code === "KeyR") actions.reset();
        if (event.code === "KeyE") actions.shift(1);
        if (event.code === "KeyQ") actions.shift(-1);
      }
    });
    addEventListener("keyup", (event) => this.#held.delete(event.code));
    // Key releases aren't reported while another window has the keyboard.
    addEventListener("blur", () => this.letGo());
  }

  letGo() {
    this.#held.clear();
  }

  /** What the player wants now. Call once a frame. */
  read(): Demand {
    const devices = connectedDevices();
    const wheel = devices.some(({ id }) => id === this.wheel?.steer.device)
      ? this.wheel
      : undefined;
    const pad = devices.find(({ mapping }) => mapping === "standard");
    this.#press(
      wheel
        ? pressedOnWheel(wheel, devices)
        : new Set(
            (["reset", "gearUp", "gearDown"] as const).filter(
              (action) => pad?.buttons[PAD[action]]?.pressed,
            ),
          ),
    );
    if (this.#held.size > 0) return demandFromKeys(this.#held);
    if (wheel) return demandFromWheel(wheel, devices);
    return pad ? demandFromPad(pad) : demandFromKeys(this.#held);
  }

  /** Acts on buttons that have gone down since the last frame. */
  #press(held: Set<ButtonAction>) {
    const isNew = (action: ButtonAction) =>
      held.has(action) && !this.#buttonsHeld.has(action);
    if (isNew("reset")) this.#actions.reset();
    if (isNew("gearUp")) this.#actions.shift(1);
    if (isNew("gearDown")) this.#actions.shift(-1);
    this.#buttonsHeld = held;
  }
}
