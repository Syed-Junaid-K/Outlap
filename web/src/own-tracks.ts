// The tracks a player has drawn or loaded, kept in the browser.
import { trackFromCones } from "./cone-file.ts";
import { type Drawing, isDrawing, trackFrom } from "./drawing.ts";
import { SavedList, type Store } from "./saved-list.ts";
import type { Track } from "./track.ts";

/** A cone file, kept as it came. */
export interface ConeTrack {
  kind: "cones";
  name: string;
  text: string;
}

export type OwnTrack = Drawing | ConeTrack;

/** Plenty for 3000 cones, and browsers only keep about 5 MB in all. */
export const LONGEST_FILE = 300_000;

const isOwnTrack = (value: unknown): boolean => {
  const { kind, name, text } = (value ?? {}) as Partial<ConeTrack>;
  return (
    isDrawing(value) ||
    (kind === "cones" &&
      typeof name === "string" &&
      typeof text === "string" &&
      text.length <= LONGEST_FILE)
  );
};

export class OwnTracks extends SavedList<OwnTrack> {
  constructor(store: Store) {
    super(store, "outlap.tracks", isOwnTrack);
  }

  /** This name if it's free, or else the first one with a number that is. */
  freeName(wanted: string): string {
    const isTaken = (name: string) =>
      this.saved.some((track) => track.name === name);
    let name = wanted;
    for (let i = 2; isTaken(name); i++) name = `${wanted} ${i}`;
    return name;
  }
}

/** Best times belong to a layout, so changing it starts them again. */
export const idOf = (own: OwnTrack) =>
  `own-${hash(JSON.stringify({ ...own, name: "" }))}`;

/** Undefined if it can't be driven yet. */
export function toTrack(own: OwnTrack): Track | undefined {
  const id = idOf(own);
  if (own.kind === "drawing") {
    const track = trackFrom(own);
    return track && { ...track, id };
  }
  try {
    return { ...trackFromCones(own.name, own.text), id };
  } catch {
    return undefined;
  }
}

/** A short number that differs for different text, near enough. */
function hash(text: string): string {
  let sum = 5381;
  for (let i = 0; i < text.length; i++) {
    sum = ((sum * 33) ^ text.charCodeAt(i)) >>> 0;
  }
  return sum.toString(36);
}
