// Things saved by name in the browser.

/** The part of `localStorage` that is used here. */
export type Store = Pick<Storage, "getItem" | "setItem">;

export class SavedList<T extends { name: string }> {
  saved: T[] = [];
  /**
   * Stored things this version can't read. They are kept, because a newer
   * version of the game may have written them.
   */
  unreadable: unknown[] = [];
  readonly #store: Store;
  readonly #key: string;
  readonly #isValid: (value: unknown) => boolean;
  /** Set once the browser refuses to store the list. This is then all there is. */
  #onlyHere = false;

  constructor(store: Store, key: string, isValid: (value: unknown) => boolean) {
    this.#store = store;
    this.#key = key;
    this.#isValid = isValid;
    this.refresh();
  }

  /** Picks up what was saved in another tab. */
  refresh() {
    if (this.#onlyHere) return;
    const stored = this.read(this.#key) as { saved?: unknown[] } | null;
    const values = Array.isArray(stored?.saved) ? stored.saved : [];
    this.saved = values.filter(this.#isValid) as T[];
    this.unreadable = values.filter((value) => !this.#isValid(value));
  }

  /**
   * Saves something under its name, in place of any other with that name. To
   * rename it, give the name it had. This and `remove` return false if the
   * browser refused to store it.
   */
  save(value: T, was = value.name): boolean {
    this.refresh();
    const index = this.saved.findIndex((other) => other.name === was);
    this.saved =
      index < 0 ? [...this.saved, value] : this.saved.with(index, value);
    return this.#writeSaved();
  }

  remove(name: string): boolean {
    this.refresh();
    this.saved = this.saved.filter((value) => value.name !== name);
    return this.#writeSaved();
  }

  #writeSaved(): boolean {
    const saved = [...this.saved, ...this.unreadable];
    this.#onlyHere = !this.write(this.#key, { saved });
    return !this.#onlyHere;
  }

  /** Null if there is nothing there, or nothing that makes sense. */
  protected read(key: string): unknown {
    try {
      return JSON.parse(this.#store.getItem(key) ?? "null");
    } catch {
      return null;
    }
  }

  protected write(key: string, value: unknown): boolean {
    try {
      this.#store.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
}
