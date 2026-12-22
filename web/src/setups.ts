import type { CarSpec } from "./spec.ts";

/** The part of `localStorage` that is used here. */
export type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "outlap.setups";

export interface Snapshot {
  current: CarSpec;
  saved: CarSpec[];
}

/** The car being set up and the setups saved by name, kept in the browser. */
export class Setups {
  /** The last valid settings, saved under a name or not. */
  current: CarSpec;
  saved: CarSpec[] = [];
  /**
   * Stored setups this version can't read. They are kept, because a newer
   * version of the game may have written them.
   */
  unreadable: unknown[] = [];
  readonly #store: Store;

  constructor(
    store: Store,
    defaultCar: CarSpec,
    isValid: (spec: unknown) => boolean,
  ) {
    this.#store = store;
    this.current = defaultCar;
    try {
      const stored = JSON.parse(store.getItem(KEY) ?? "{}");
      if (stored.current && isValid(stored.current))
        this.current = stored.current;
      for (const spec of stored.saved ?? []) {
        (isValid(spec) ? this.saved : this.unreadable).push(spec);
      }
    } catch {
      // Storage is blocked or holds something else. Start from the default car.
    }
  }

  /** Each change returns false if the browser refused to store it. */
  setCurrent(spec: CarSpec): boolean {
    this.current = spec;
    return this.#write();
  }

  save(spec: CarSpec): boolean {
    const index = this.saved.findIndex((other) => other.name === spec.name);
    this.saved =
      index < 0 ? [...this.saved, spec] : this.saved.with(index, spec);
    return this.setCurrent(spec);
  }

  remove(name: string): boolean {
    this.saved = this.saved.filter((spec) => spec.name !== name);
    return this.#write();
  }

  snapshot(): Snapshot {
    return { current: this.current, saved: this.saved };
  }

  restore({ current, saved }: Snapshot): boolean {
    this.saved = saved;
    return this.setCurrent(current);
  }

  #write(): boolean {
    const { current, saved, unreadable } = this;
    try {
      this.#store.setItem(
        KEY,
        JSON.stringify({ current, saved: [...saved, ...unreadable] }),
      );
      return true;
    } catch {
      return false;
    }
  }
}
