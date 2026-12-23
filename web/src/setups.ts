import { SavedList, type Store } from "./saved-list.ts";
import type { CarSpec } from "./spec.ts";

// Kept apart, so that changing the car in one tab can't undo a save in another.
const CURRENT = "outlap.current";
const SAVED = "outlap.setups";

/** The car being set up and the setups saved by name, kept in the browser. */
export class Setups extends SavedList<CarSpec> {
  /** The car in use, saved under a name or not. */
  current: CarSpec;

  constructor(
    store: Store,
    defaultCar: CarSpec,
    isValid: (spec: unknown) => boolean,
  ) {
    super(store, SAVED, isValid);
    const current = this.read(CURRENT);
    this.current = isValid(current) ? (current as CarSpec) : defaultCar;
  }

  /** Returns false if the browser refused to store it. */
  setCurrent(spec: CarSpec): boolean {
    this.current = spec;
    return this.write(CURRENT, spec);
  }
}
