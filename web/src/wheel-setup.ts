// The page that teaches the game a steering wheel, one control at a time.
import { make } from "./make.ts";
import {
  type Action,
  Capture,
  connectedDevices,
  demandFromWheel,
  type WheelSetup,
} from "./wheel.ts";

interface Step {
  action: Action;
  text: string;
  /** Not every wheel has paddles, and electric cars have one gear. */
  isOptional?: boolean;
}

const STEPS: Step[] = [
  {
    action: "steer",
    text: "Turn the wheel left to where you want full lock, then straighten it. About a third of a turn feels like a real car.",
  },
  {
    action: "throttle",
    text: "Press the throttle all the way down, then let go.",
  },
  {
    action: "brake",
    text: "Press the brake as hard as you want, then let go.",
  },
  {
    action: "gearUp",
    text: "Pull the paddle or button for a higher gear.",
    isOptional: true,
  },
  {
    action: "gearDown",
    text: "Pull the paddle or button for a lower gear.",
    isOptional: true,
  },
  {
    action: "reset",
    text: "Press the button that should reset the car.",
    isOptional: true,
  },
];

const READY = "Your wheel is set up. Try it here before you drive.";

/** `save` returns false if the browser refused to store the setup. */
export function mountWheelSetup(
  dialog: HTMLDialogElement,
  current: WheelSetup | undefined,
  save: (setup: WheelSetup | undefined) => boolean,
) {
  let setup = current;
  /** What has been learned so far, while setting up. */
  let learned: Partial<WheelSetup> = {};
  let step = -1;
  let capture: Capture | undefined;

  const text = make("p", { role: "status" });
  const seen = make("p", { className: "hint" });
  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  const start = button("Start", () => {
    learned = {};
    go(0);
  });
  const skip = button("Skip", () => go(step + 1));
  const forget = button("Forget this wheel", () => {
    setup = undefined;
    save(undefined);
    show();
    start.focus();
  });

  const meter = (label: string, min: number) => {
    const bar = make("meter", { min, max: 1 });
    return { bar, row: make("label", {}, label, bar) };
  };
  const steer = meter("Steering", -1);
  const throttle = meter("Throttle", 0);
  const brake = meter("Brake", 0);
  const meters = make(
    "div",
    { className: "meters" },
    steer.row,
    throttle.row,
    brake.row,
  );
  dialog.append(
    text,
    seen,
    meters,
    make("div", { className: "buttons" }, start, skip, forget),
  );

  function go(next: number) {
    step = next;
    const wanted = STEPS[step];
    if (wanted) {
      capture = new Capture(wanted.action, connectedDevices(), learned);
    } else {
      setup = learned as WheelSetup;
      step = -1;
      capture = undefined;
      if (!save(setup)) {
        show();
        text.textContent = `${READY} This browser is blocking storage, so you will have to do this again next time.`;
        return;
      }
    }
    show();
  }

  function show() {
    const now = STEPS[step];
    text.textContent = now
      ? `${step + 1} of ${STEPS.length}. ${now.text}`
      : setup
        ? READY
        : "Turn the wheel a little and press each pedal once, so the browser notices them. Then hold the wheel straight, take your feet off, and start.";
    start.textContent = now ? "Start again" : setup ? "Set up again" : "Start";
    skip.hidden = !now?.isOptional;
    forget.hidden = now !== undefined || !setup;
    meters.hidden = now !== undefined || !setup;
  }

  function watch() {
    if (!dialog.open) return;
    const devices = connectedDevices();
    const names = devices.map(({ id }) => id.replace(/ \(.*/, "")).join(", ");
    const found = names
      ? `Connected: ${names}`
      : "Nothing found yet. Press a button on the wheel.";
    if (seen.textContent !== found) seen.textContent = found;
    start.disabled = devices.length === 0;

    const action = STEPS[step]?.action;
    const binding = capture?.see(devices);
    if (action && binding) {
      learned[action] = binding;
      go(step + 1);
    }
    if (setup && step < 0) {
      const demand = demandFromWheel(setup, devices);
      // Left is positive in the physics, but belongs on the left here.
      steer.bar.value = -demand.steer;
      throttle.bar.value = demand.throttle;
      brake.bar.value = demand.brake;
    }
    requestAnimationFrame(watch);
  }

  return {
    open() {
      step = -1;
      capture = undefined;
      show();
      dialog.showModal();
      watch();
    },
  };
}
