// The best run at each event, kept in the browser.
import type { Store } from "./saved-list.ts";

const KEY = "outlap.best";

export interface Best {
  /** With penalties. */
  seconds: number;
  /** Name of the setup it was driven with. */
  car: string;
}

const isBest = (value: unknown): value is Best => {
  const { seconds, car } = (value ?? {}) as Partial<Best>;
  return Number.isFinite(seconds) && typeof car === "string";
};

export class BestTimes {
  readonly #store: Store;
  readonly #times: Record<string, unknown>;

  constructor(store: Store) {
    this.#store = store;
    this.#times = this.#read();
  }

  get(track: string): Best | undefined {
    const best = this.#times[track];
    return isBest(best) ? best : undefined;
  }

  set(track: string, best: Best) {
    this.#times[track] = best;
    try {
      this.#store.setItem(KEY, JSON.stringify(this.#times));
    } catch {
      // The browser won't store it, so it only lasts until the page closes.
    }
  }

  #read(): Record<string, unknown> {
    try {
      const stored = JSON.parse(this.#store.getItem(KEY) ?? "null");
      // Spreading also copes with a stored value that isn't an object.
      return { ...stored };
    } catch {
      return {};
    }
  }
}
