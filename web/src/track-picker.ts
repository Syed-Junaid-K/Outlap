// The list of tracks: the three events, then the player's own.
import { ConeFileError, readCones, trackFromCones } from "./cone-file.ts";
import { mountDesigner } from "./designer.ts";
import { make } from "./make.ts";
import {
  type ConeTrack,
  idOf,
  LONGEST_FILE,
  OwnTracks,
  toTrack,
} from "./own-tracks.ts";
import type { Store } from "./saved-list.ts";
import type { Track } from "./track.ts";

interface Options {
  store: Store;
  /** The three events. The first is the one the game starts on. */
  events: Track[];
  /** The screen for drawing a track. */
  dialog: HTMLDialogElement;
  /** Called when the player goes to another track. */
  onPick(track: Track): void;
  /** Called before a dialog opens. */
  onLeave(): void;
}

export function mountTracks(
  root: HTMLElement,
  { store, events, dialog, onPick, onLeave }: Options,
) {
  const tracks = new OwnTracks(store);
  let driven = events[0]?.id;
  /** Set while the track being driven is one of the player's own. */
  let drivenName: string | undefined;

  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  // Buttons rather than a menu, because a menu would take the arrow keys.
  const eventButtons = events.map((track) => ({
    id: track.id,
    button: button(track.name, () => pick(track)),
  }));
  const own = make("ul", { className: "own" });
  const message = make("p", { className: "message" });
  const text = make("span", { role: "status" });
  const undo = make("button", { type: "button", textContent: "Undo" });
  message.append(text, undo);
  const file = make("input", { type: "file", accept: ".csv,text/csv" });
  file.hidden = true;

  root.append(
    make(
      "div",
      { className: "events joined" },
      ...eventButtons.map(({ button }) => button),
    ),
    own,
    make(
      "div",
      { className: "choices" },
      button("Draw a track", () => design()),
      button("Load cone file", () => file.click()),
    ),
    file,
    message,
  );

  const designer = mountDesigner(dialog, tracks, driveOwn);
  dialog.addEventListener("close", () => {
    // Changes to the track being driven take effect, if it still works.
    const own = tracks.saved.find(({ name }) => name === drivenName);
    if (own && idOf(own) !== driven && toTrack(own)) driveOwn(own.name);
    else show();
  });

  function say(what: string, onUndo?: () => void) {
    text.textContent = what;
    message.hidden = what === "";
    undo.hidden = !onUndo;
    undo.onclick = () => {
      onUndo?.();
      say("");
    };
  }

  function pick(track: Track, name?: string) {
    [driven, drivenName] = [track.id, name];
    say("");
    show();
    onPick(track);
  }

  function driveOwn(name: string) {
    const own = tracks.saved.find((track) => track.name === name);
    const track = own && toTrack(own);
    if (track) pick(track, name);
    // A drawing that isn't finished opens where it can be.
    else design(name);
  }

  function design(name?: string) {
    onLeave();
    say("");
    designer.open(name);
  }

  function show() {
    for (const { id, button } of eventButtons) {
      button.ariaPressed = String(id === driven);
    }
    own.replaceChildren(
      ...tracks.saved.map((track) => {
        const go = button(track.name, () => driveOwn(track.name));
        go.className = "name";
        go.ariaPressed = String(idOf(track) === driven);
        const change =
          track.kind === "drawing"
            ? button("Edit", () => design(track.name))
            : button("Delete", () => remove(track));
        change.ariaLabel = `${change.textContent} ${track.name}`;
        return make("li", { className: "joined" }, go, change);
      }),
    );
    own.hidden = tracks.saved.length === 0;
  }

  function remove(track: ConeTrack) {
    tracks.remove(track.name);
    show();
    say(`Deleted ${track.name}.`, () => {
      tracks.save(track);
      show();
    });
  }

  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    // Lets the same file be chosen again after it has been put right.
    file.value = "";
    if (!chosen) return;
    if (chosen.size > LONGEST_FILE) {
      say(`${chosen.name} is too big for a cone file.`);
      return;
    }
    try {
      const contents = await chosen.text();
      const name = tracks.freeName(
        chosen.name
          .replace(/\.csv$/i, "")
          .replaceAll("_", " ")
          .slice(0, 40),
      );
      trackFromCones(name, contents);
      const { cones, skipped } = readCones(contents);
      const isStored = tracks.save({ kind: "cones", name, text: contents });
      driveOwn(name);
      say(
        [
          `Loaded ${name}, with ${cones.length} cones.`,
          skipped.length > 0
            ? `Lines that aren't cones were left out: ${skipped.slice(0, 5).join(", ")}.`
            : "",
          isStored
            ? ""
            : "This browser is blocking storage, so it will be lost when you close the page.",
        ].join(" "),
      );
    } catch (error) {
      if (!(error instanceof ConeFileError)) throw error;
      say(`${chosen.name} can't be used. ${error.message}`);
    }
  });

  say("");
  show();
}
