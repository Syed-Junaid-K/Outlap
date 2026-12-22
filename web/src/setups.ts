import type { CarSpec } from "./spec.ts";

/** The part of `localStorage` that is used here. */
export type Store = Pick<Storage, "getItem" | "setItem">;

// Kept apart, so that changing the car in one tab can't undo a save in another.
const CURRENT = "outlap.current";
const SAVED = "outlap.setups";

/** The car being set up and the setups saved by name, kept in the browser. */
export class Setups {
  /** The car in use, saved under a name or not. */
  current: CarSpec;
  saved: CarSpec[] = [];
  /**
   * Stored setups this version can't read. They are kept, because a newer
   * version of the game may have written them.
   */
  unreadable: unknown[] = [];
  readonly #store: Store;
  readonly #isValid: (spec: unknown) => boolean;
  /** Set once the browser refuses to store setups. This list is then all there is. */
  #onlyHere = false;

  constructor(
    store: Store,
    defaultCar: CarSpec,
    isValid: (spec: unknown) => boolean,
  ) {
    this.#store = store;
    this.#isValid = isValid;
    const current = this.#read(CURRENT);
    this.current = isValid(current) ? (current as CarSpec) : defaultCar;
    this.refresh();
  }

  /** Picks up setups saved in another tab. */
  refresh() {
    if (this.#onlyHere) return;
    const stored = this.#read(SAVED) as { saved?: unknown[] } | null;
    const specs = Array.isArray(stored?.saved) ? stored.saved : [];
    this.saved = specs.filter(this.#isValid) as CarSpec[];
    this.unreadable = specs.filter((spec) => !this.#isValid(spec));
  }

  /** Each change returns false if the browser refused to store it. */
  setCurrent(spec: CarSpec): boolean {
    this.current = spec;
    return this.#write(CURRENT, spec);
  }

  /** Saves a setup under its name, in place of any other with that name. */
  save(spec: CarSpec): boolean {
    this.refresh();
    const index = this.saved.findIndex((other) => other.name === spec.name);
    this.saved =
      index < 0 ? [...this.saved, spec] : this.saved.with(index, spec);
    return this.#writeSaved();
  }

  remove(name: string): boolean {
    this.refresh();
    this.saved = this.saved.filter((spec) => spec.name !== name);
    return this.#writeSaved();
  }

  #writeSaved(): boolean {
    const saved = [...this.saved, ...this.unreadable];
    this.#onlyHere = !this.#write(SAVED, { saved });
    return !this.#onlyHere;
  }

  /** Null if there is nothing there, or nothing that makes sense. */
  #read(key: string): unknown {
    try {
      return JSON.parse(this.#store.getItem(key) ?? "null");
    } catch {
      return null;
    }
  }

  #write(key: string, value: unknown): boolean {
    try {
      this.#store.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
}
