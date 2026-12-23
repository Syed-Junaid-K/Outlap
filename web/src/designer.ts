// The screen for drawing a track. Every change is kept, like in car settings.
import {
  type Drawing,
  MAX_CORNERS,
  type Plan,
  planOf,
  WIDTHS,
} from "./drawing.ts";
import { make } from "./make.ts";
import type { OwnTracks } from "./own-tracks.ts";
import type { Cone, Point } from "./track.ts";

/** Size of the ground to draw on, m. */
const FIELD = { x: 240, y: 150 };
/** A click this close to a corner is meant for that corner, m. */
const CORNER_SIZE = 3;

type Selection = { corner: number } | { leg: number } | undefined;

const SVG = "http://www.w3.org/2000/svg";

function draw(
  tag: string,
  attributes: Record<string, string | number> = {},
  ...children: (Node | string)[]
): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  element.append(...children);
  return element;
}

// Up the page is y, but SVG counts down it.
const down = (y: number) => FIELD.y - y;
const pointsOf = (line: Point[]) =>
  line.map(({ x, y }) => `${x.toFixed(2)},${down(y).toFixed(2)}`).join(" ");

const clamp = (value: number, most: number) =>
  Math.min(Math.max(Math.round(value), 0), most);

const NOT_STORED =
  "This browser is blocking storage, so it will be lost when you close the page.";

export interface Designer {
  /** Opens a saved drawing, or starts a new one. */
  open(name?: string): void;
}

export function mountDesigner(
  dialog: HTMLDialogElement,
  tracks: OwnTracks,
  onDrive: (name: string) => void,
): Designer {
  let drawing = blank();
  let selected: Selection;
  let undone: Drawing[] = [];
  /** True once the browser has refused to store something. */
  let isBlocked = false;

  function blank(): Drawing {
    return {
      kind: "drawing",
      name: tracks.freeName("My track"),
      width: 4,
      isLoop: false,
      corners: [],
      slaloms: [],
    };
  }

  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };

  const plan = draw("svg", {
    viewBox: `0 0 ${FIELD.x} ${FIELD.y}`,
    role: "group",
    "aria-label": "The track from above",
  }) as SVGSVGElement;
  const name = make("input", { id: "track-name", maxLength: 40 });
  const nameNote = make("p", { className: "name-note", role: "status" });
  const width = make("input", {
    id: "track-width",
    type: "number",
    min: String(WIDTHS[0]),
    max: String(WIDTHS[1]),
    step: "0.5",
  });
  const loop = make("input", { type: "checkbox" });
  const slalom = make("input", { type: "checkbox" });
  const slalomRow = make("label", {}, slalom, "Slalom cones along it");
  const chosen = make("p");
  const undo = button("Undo", goBack);
  const add = button("Add corner", addCorner);
  const remove = button("Delete corner", removeCorner);
  const length = make("p", { className: "length" });
  const notes = make("ul", { role: "status" });
  const drive = button("Drive it", () => {
    onDrive(drawing.name);
    dialog.close();
  });
  drive.className = "main";
  const forget = button("Delete track", () => {
    // It can still be brought back with undo, until the screen is closed.
    undone.push(drawing);
    tracks.remove(drawing.name);
    [drawing, selected] = [blank(), undefined];
    show();
  });

  dialog.append(
    make(
      "div",
      { className: "designer" },
      plan,
      make(
        "div",
        { className: "tools" },
        make("label", { htmlFor: "track-name", textContent: "Name" }),
        name,
        nameNote,
        make("label", {
          htmlFor: "track-width",
          textContent: "Width in metres",
        }),
        width,
        make("label", {}, loop, "Lead back to the start"),
        make("div", { className: "chosen" }, chosen, slalomRow),
        make("div", { className: "choices" }, undo, add, remove),
        length,
        notes,
        make("div", { className: "choices" }, drive, forget),
      ),
    ),
  );

  /** Keeps the drawing as it is now, once there is something to keep. */
  function store(was = drawing.name) {
    if (drawing.corners.length === 0) tracks.remove(was);
    else isBlocked = !tracks.save(drawing, was);
  }

  /** Makes a change that can be undone. */
  function change(to: Partial<Drawing>) {
    undone.push(drawing);
    drawing = { ...drawing, ...to };
    store();
    show();
  }

  function goBack() {
    const before = undone.pop();
    if (!before) return;
    const { name } = drawing;
    [drawing, selected] = [before, undefined];
    store(name);
    show();
  }

  /** Corners on top of each other leave no direction to go in. */
  const areApart = ({ corners, isLoop }: Drawing) =>
    corners.every((corner, index) => {
      const next = corners[index + 1] ?? (isLoop ? corners[0] : undefined);
      return (
        !next ||
        next === corner ||
        Math.hypot(next.x - corner.x, next.y - corner.y) >= 1
      );
    });

  function addCorner() {
    const [last, before] = [drawing.corners.at(-1), drawing.corners.at(-2)];
    if ("leg" in (selected ?? {})) {
      const { leg } = selected as { leg: number };
      const [a, b] = [drawing.corners[leg], cornerAfter(leg)] as [Point, Point];
      insert(leg + 1, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    } else if (!last) {
      insert(0, { x: 40, y: 40 });
    } else {
      // Straight on, or back the other way at the edge.
      const course = before
        ? Math.atan2(last.y - before.y, last.x - before.x)
        : 0;
      const [dx, dy] = [30 * Math.cos(course), 30 * Math.sin(course)];
      const keep = (at: number, by: number, most: number) =>
        at + by < 0 || at + by > most ? at - by : at + by;
      insert(drawing.corners.length, {
        x: keep(last.x, dx, FIELD.x),
        y: keep(last.y, dy, FIELD.y),
      });
    }
  }

  function insert(index: number, at: Point) {
    if (drawing.corners.length >= MAX_CORNERS) return;
    const corner = { x: clamp(at.x, FIELD.x), y: clamp(at.y, FIELD.y) };
    const next = {
      corners: drawing.corners.toSpliced(index, 0, corner),
      // Slaloms further on now start from a later corner.
      slaloms: drawing.slaloms.map((leg) => (leg >= index ? leg + 1 : leg)),
    };
    if (!areApart({ ...drawing, ...next })) return;
    selected = { corner: index };
    change(next);
    focusOn(`corner-${index}`);
  }

  function removeCorner() {
    if (!selected || !("corner" in selected)) return;
    const { corner } = selected;
    const corners = drawing.corners.toSpliced(corner, 1);
    const next = {
      corners,
      isLoop: drawing.isLoop && corners.length >= 3,
      slaloms: drawing.slaloms
        .filter((leg) => leg !== corner && leg < corners.length)
        .map((leg) => (leg > corner ? leg - 1 : leg)),
    };
    if (!areApart({ ...drawing, ...next })) return;
    selected =
      corners.length > 0 ? { corner: Math.max(corner - 1, 0) } : undefined;
    change(next);
    focusOn(`corner-${Math.max(corner - 1, 0)}`);
  }

  function moveCorner(index: number, to: Point): boolean {
    const corner = { x: clamp(to.x, FIELD.x), y: clamp(to.y, FIELD.y) };
    const next = { ...drawing, corners: drawing.corners.with(index, corner) };
    if (!areApart(next)) return false;
    drawing = next;
    return true;
  }

  const cornerAfter = (index: number) =>
    drawing.corners[(index + 1) % drawing.corners.length];

  function placeOf(event: PointerEvent): Point {
    const matrix = plan.getScreenCTM()?.inverse();
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix,
    );
    return { x, y: down(y) };
  }

  // The browser would move the focus off the corner that was just clicked.
  plan.addEventListener("mousedown", (event) => event.preventDefault());
  plan.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const at = placeOf(event);
    const near = drawing.corners.findIndex(
      ({ x, y }) => Math.hypot(x - at.x, y - at.y) <= CORNER_SIZE,
    );
    const leg = (event.target as Element).getAttribute("data-leg");
    const wasLast =
      selected &&
      "corner" in selected &&
      selected.corner === drawing.corners.length - 1;
    if (
      near === 0 &&
      wasLast &&
      !drawing.isLoop &&
      drawing.corners.length > 2
    ) {
      // Clicking the first corner straight after the last one joins them up.
      change({ isLoop: true });
      return;
    }
    if (near < 0 && leg !== null) {
      selected = { leg: Number(leg) };
      show();
      focusOn(`leg-${leg}`);
      return;
    }
    if (near < 0) {
      if (drawing.isLoop) {
        selected = undefined;
        show();
        return;
      }
      insert(drawing.corners.length, at);
    } else {
      selected = { corner: near };
      show();
      focusOn(`corner-${near}`);
    }
    if (!selected || !("corner" in selected)) return;

    // Follows the pointer until it is let go.
    const { corner } = selected;
    const before = drawing;
    plan.setPointerCapture(event.pointerId);
    const follow = (moved: PointerEvent) => {
      if (moveCorner(corner, placeOf(moved))) show();
    };
    const stop = () => {
      plan.removeEventListener("pointermove", follow);
      plan.removeEventListener("pointerup", stop);
      plan.removeEventListener("pointercancel", stop);
      if (drawing === before) return;
      // A new corner that is dragged into place is one change, not two.
      if (near >= 0) undone.push(before);
      store();
      show();
      focusOn(`corner-${corner}`);
    };
    plan.addEventListener("pointermove", follow);
    plan.addEventListener("pointerup", stop);
    plan.addEventListener("pointercancel", stop);
  });

  plan.addEventListener("focusin", (event) => {
    const element = event.target as Element;
    const [corner, leg] = ["data-corner", "data-leg"].map((name) =>
      element.getAttribute(name),
    );
    const next = corner
      ? { corner: Number(corner) }
      : leg
        ? { leg: Number(leg) }
        : undefined;
    if (!next || JSON.stringify(next) === JSON.stringify(selected)) return;
    selected = next;
    show();
  });

  plan.addEventListener("keydown", (event) => {
    if (!selected || !("corner" in selected)) return;
    const { corner } = selected;
    const at = drawing.corners[corner];
    const step = event.shiftKey ? 10 : 1;
    const by = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }[event.key];
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeCorner();
    } else if (at && by) {
      event.preventDefault();
      const before = drawing;
      if (
        !moveCorner(corner, { x: at.x + (by[0] ?? 0), y: at.y + (by[1] ?? 0) })
      )
        return;
      undone.push(before);
      store();
      show();
      focusOn(`corner-${corner}`);
    }
  });

  dialog.addEventListener("keydown", (event) => {
    const isTyping = event.target === name || event.target === width;
    if (isTyping || event.key.toLowerCase() !== "z") return;
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    goBack();
  });

  name.addEventListener("input", () => {
    const next = name.value.trim();
    const isTaken =
      next !== drawing.name &&
      tracks.saved.some((other) => other.name === next);
    nameNote.textContent = isTaken
      ? "You already have a track with this name."
      : next === ""
        ? "It needs a name."
        : "";
    name.setAttribute("aria-invalid", String(nameNote.textContent !== ""));
    if (nameNote.textContent !== "") return;
    const was = drawing.name;
    drawing = { ...drawing, name: next };
    store(was);
  });
  width.addEventListener("change", () => {
    const next = Number(width.value);
    const isFine = next >= WIDTHS[0] && next <= WIDTHS[1];
    if (isFine) change({ width: next });
    else width.value = String(drawing.width);
  });
  loop.addEventListener("change", () => {
    if (!areApart({ ...drawing, isLoop: loop.checked })) return show();
    const last = drawing.corners.length - 1;
    change({
      isLoop: loop.checked,
      slaloms: drawing.slaloms.filter((leg) => loop.checked || leg !== last),
    });
  });
  slalom.addEventListener("change", () => {
    if (!selected || !("leg" in selected)) return;
    const { leg } = selected;
    change({
      slaloms: slalom.checked
        ? [...drawing.slaloms, leg]
        : drawing.slaloms.filter((other) => other !== leg),
    });
  });

  /** The plan is drawn again after each change, which loses the focus. */
  function focusOn(id: string) {
    plan.querySelector<SVGElement>(`#${id}`)?.focus();
  }

  function show() {
    const focused = plan.contains(document.activeElement)
      ? document.activeElement?.id
      : undefined;
    const worked = planOf(drawing);
    const { corners, isLoop } = drawing;
    plan.replaceChildren(
      ...groundLines(),
      ...(worked ? trackShapes(worked) : []),
      ...legShapes(),
      ...corners.map((corner, index) => cornerShape(corner, index)),
    );
    if (corners.length === 0) {
      plan.append(
        draw(
          "text",
          { x: FIELD.x / 2, y: FIELD.y / 2, class: "invite" },
          "Click to put down the start, then each corner",
        ),
      );
    }
    if (focused) focusOn(focused);

    if (document.activeElement !== name) {
      name.value = drawing.name;
      nameNote.textContent = "";
      name.setAttribute("aria-invalid", "false");
    }
    width.value = String(drawing.width);
    loop.checked = isLoop;
    loop.disabled = corners.length < 3;
    undo.disabled = undone.length === 0;
    add.disabled =
      corners.length >= MAX_CORNERS ||
      (isLoop && !(selected && "leg" in selected));
    remove.disabled = !(selected && "corner" in selected);
    forget.disabled = corners.length === 0;
    drive.disabled = !worked || worked.problems.length > 0;

    slalomRow.hidden = !(selected && "leg" in selected);
    if (selected && "leg" in selected) {
      const { leg } = selected;
      const [a, b] = [corners[leg], cornerAfter(leg)] as [Point, Point];
      const metres = Math.hypot(b.x - a.x, b.y - a.y).toFixed(0);
      chosen.textContent = `From corner ${leg + 1} to ${((leg + 1) % corners.length) + 1}, ${metres} m`;
      slalom.checked = drawing.slaloms.includes(leg);
    } else if (selected) {
      const { x, y } = corners[selected.corner] ?? { x: 0, y: 0 };
      chosen.textContent = `Corner ${selected.corner + 1}, at ${x}, ${y} m. Drag it, or use the arrow keys.`;
    } else {
      chosen.textContent =
        "Click a corner to move it, or the line between two for a slalom.";
    }

    length.textContent = worked
      ? `${worked.length.toFixed(0)} m from start to finish`
      : "";
    const lines = [
      ...(worked?.problems ?? []).map((text) => ({
        text,
        className: "problem",
      })),
      ...(worked?.advice ?? []).map((text) => ({ text, className: "advice" })),
      ...(isBlocked ? [{ text: NOT_STORED, className: "advice" }] : []),
    ];
    const said = lines.map(({ text }) => text).join("\n");
    // Only touched when it changes, so it isn't read out on every move.
    if (notes.dataset.said !== said) {
      notes.dataset.said = said;
      notes.replaceChildren(
        ...lines.map(({ text, className }) =>
          make("li", { className, textContent: text }),
        ),
      );
    }
  }

  function groundLines(): SVGElement[] {
    let [fine, bold] = ["", ""];
    const add = (at: number, path: string) => {
      if (at % 50 === 0) bold += path;
      else fine += path;
    };
    for (let x = 0; x <= FIELD.x; x += 10) add(x, `M${x} 0V${FIELD.y}`);
    for (let y = 0; y <= FIELD.y; y += 10) add(y, `M0 ${down(y)}H${FIELD.x}`);
    return [
      draw("path", { d: fine, class: "grid" }),
      draw("path", { d: bold, class: "grid bold" }),
      draw(
        "text",
        { x: 1.5, y: FIELD.y - 2, class: "scale" },
        "Squares are 10 m",
      ),
    ];
  }

  function trackShapes({ layout, start }: Plan): SVGElement[] {
    const dots = (colour: Cone["colour"]) =>
      draw("path", {
        class: `cones ${colour}`,
        d: layout.cones
          .filter((cone) => cone.colour === colour)
          .map(({ x, y }) => `M${x.toFixed(2)} ${down(y).toFixed(2)}h0`)
          .join(""),
      });
    const turn = (-start.heading * 180) / Math.PI;
    return [
      ...layout.lanes.map(({ line, halfWidth }) =>
        draw("polyline", {
          points: pointsOf(line),
          class: "lane",
          "stroke-width": 2 * halfWidth,
        }),
      ),
      dots("blue"),
      dots("yellow"),
      dots("orange"),
      // Which way to go from the start line.
      draw("path", {
        d: "M-7 -1.6L-2.5 0L-7 1.6z",
        class: "arrow",
        transform: `translate(${start.x} ${down(start.y)}) rotate(${turn})`,
      }),
    ];
  }

  /** The straight lines between corners, which can be clicked. */
  function legShapes(): SVGElement[] {
    const { corners, isLoop } = drawing;
    return corners.slice(0, isLoop ? undefined : -1).map((from, leg) => {
      const to = cornerAfter(leg) as Point;
      const isChosen = selected && "leg" in selected && selected.leg === leg;
      return draw(
        "g",
        {
          id: `leg-${leg}`,
          class: isChosen ? "leg chosen" : "leg",
          tabindex: 0,
          role: "button",
          "aria-label": `From corner ${leg + 1} to ${((leg + 1) % corners.length) + 1}`,
          "data-leg": leg,
        },
        ...["line", "catch"].map((kind) =>
          draw("line", {
            x1: from.x,
            y1: down(from.y),
            x2: to.x,
            y2: down(to.y),
            class: kind,
            "data-leg": leg,
          }),
        ),
      );
    });
  }

  function cornerShape({ x, y }: Point, index: number): SVGElement {
    const isChosen =
      selected && "corner" in selected && selected.corner === index;
    return draw(
      "g",
      {
        id: `corner-${index}`,
        class: isChosen ? "corner chosen" : "corner",
        tabindex: 0,
        role: "button",
        "aria-label": `Corner ${index + 1}`,
        "data-corner": index,
        transform: `translate(${x} ${down(y)})`,
      },
      draw("circle", { r: 2.6 }),
      draw("text", { y: 0.2 }, String(index + 1)),
    );
  }

  return {
    open(wanted) {
      const saved = tracks.saved.find((track) => track.name === wanted);
      if (saved?.kind === "drawing") drawing = saved;
      else if (drawing.corners.length > 0) drawing = blank();
      [undone, selected] = [[], undefined];
      show();
      dialog.showModal();
    },
  };
}
