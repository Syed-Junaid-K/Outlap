// The settings page: a setup sheet for every value in the car spec.
import { FIELDS, type Field, GROUPS, readPath, withPath } from "./fields.ts";
import type { Setups } from "./setups.ts";
import type { CarSpec, SpecError } from "./spec.ts";

type Type = CarSpec["powertrain"]["type"];

interface Options {
  setups: Setups;
  /** The recommended car for each kind of powertrain. */
  defaults: Record<Type, CarSpec>;
  /** Asks the physics what is wrong with a spec, if anything. */
  check(spec: CarSpec): SpecError | undefined;
}

/** Makes an element, sets its properties and fills it. */
function make<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Partial<HTMLElementTagNameMap[Tag]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

/** Units that are words get a space: 300 kg, but 45% and 30°. */
const unitAfter = ({ unit }: Field) =>
  /^[a-z]/i.test(unit) ? ` ${unit}` : unit;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function mountSettings(
  root: HTMLElement,
  { setups, defaults, check }: Options,
): void {
  /** What the page shows. It may be invalid, unlike `setups.current`. */
  let draft = setups.current;
  /** Fields whose text could not be read as a value, with the reason. */
  const unread = new Map<string, string>();
  /** Swapped in when the powertrain type changes, so edits aren't lost. */
  let powertrains = powertrainsFor(draft);
  let rows = new Map<string, ReturnType<typeof makeRow>>();

  const picker = make("select", { id: "setup" });
  const remove = make("button", { type: "button", textContent: "Delete" });
  const save = make("button", { type: "submit", textContent: "Save setup" });
  const reset = make("button", {
    type: "button",
    textContent: "Reset to defaults",
  });
  const message = make("span");
  message.setAttribute("role", "status");
  const undo = make("button", { type: "button", textContent: "Undo" });
  undo.hidden = true;
  const sheet = make("div", { className: "sheet" });

  const form = make(
    "form",
    { noValidate: true },
    make(
      "div",
      { className: "bar" },
      make("label", { htmlFor: "setup", textContent: "Setup" }),
      picker,
      remove,
      save,
      reset,
      make("p", { className: "message" }, message, undo),
    ),
    sheet,
  );
  root.append(form);

  function powertrainsFor(spec: CarSpec): Record<Type, CarSpec["powertrain"]> {
    return {
      ev: defaults.ev.powertrain,
      cv: defaults.cv.powertrain,
      [spec.powertrain.type]: spec.powertrain,
    };
  }

  const isDefault = (name: string) =>
    Object.values(defaults).some((spec) => spec.name === name);
  const find = (name: string) =>
    [...Object.values(defaults), ...setups.saved].find(
      (spec) => spec.name === name,
    );

  function say(text: string, onUndo?: () => void) {
    message.textContent = text;
    undo.hidden = !onUndo;
    undo.onclick = onUndo ?? null;
  }

  /** Does something that replaces the player's work, and offers to undo it. */
  function act(done: string, change: () => boolean) {
    const before = { ...setups.snapshot(), draft };
    const stored = change();
    show(setups.current);
    say(
      stored
        ? done
        : `${done} This browser is blocking storage, so it will be lost when you close the page.`,
      () => {
        setups.restore(before);
        show(before.draft);
        say("Undone.");
        undo.hidden = true;
        picker.focus();
      },
    );
  }

  /** Puts a whole spec on the page. */
  function show(spec: CarSpec) {
    draft = spec;
    unread.clear();
    powertrains = powertrainsFor(spec);
    draw();
  }

  function draw() {
    const recommended = defaults[draft.powertrain.type];
    // Every control is made again, so put the keyboard back where it was.
    const focused = document.activeElement?.id;
    rows = new Map();
    sheet.replaceChildren(
      ...GROUPS.map(({ title, fields }) => {
        const shown = fields.filter(
          // A motor has no gearbox and an engine has no battery limit.
          ({ path }) =>
            !path.startsWith("powertrain.") ||
            readPath(recommended, path) !== undefined,
        );
        return make(
          "section",
          {},
          make("h2", { textContent: title }),
          ...shown.map((field) => {
            const row = makeRow(field, readPath(draft, field.path), (text) =>
              edit(field, text),
            );
            rows.set(field.path, row);
            return row.element;
          }),
        );
      }),
    );
    if (focused) document.getElementById(focused)?.focus();
    update();
  }

  function edit(field: Field, text: string) {
    say("");
    if (field.path === "powertrain.type") {
      powertrains[draft.powertrain.type] = draft.powertrain;
      draft = withPath(draft, "powertrain", powertrains[text as Type]);
      for (const path of unread.keys()) {
        if (path.startsWith("powertrain.")) unread.delete(path);
      }
      draw();
      return;
    }
    try {
      draft = withPath(draft, field.path, field.parse(text));
      unread.delete(field.path);
    } catch (error) {
      unread.set(field.path, (error as Error).message);
    }
    update();
  }

  /** What is wrong, by field. The physics reports one problem at a time. */
  function problems(): Map<string, string> {
    const found = new Map(unread);
    const error = unread.size === 0 ? check(draft) : undefined;
    if (error) found.set(error.field, explain(error));
    return found;
  }

  /** Brings the marks, messages and setup list in line with the draft. */
  function update() {
    const recommended = defaults[draft.powertrain.type];
    const wrong = problems();
    for (const [path, row] of rows) {
      const value = readPath(draft, path);
      const usual = readPath(recommended, path);
      const changed =
        path !== "name" && (unread.has(path) || !same(value, usual));
      row.mark(changed ? usual : undefined, changed, wrong.get(path));
    }
    if (wrong.size === 0 && !same(draft, setups.current)) {
      if (!setups.setCurrent(draft)) {
        say("This browser is blocking storage, so changes will be lost.");
      }
    }

    const saved = find(draft.name);
    const edited = unread.size > 0 || !saved || !same(draft, saved);
    const names = (specs: CarSpec[]) =>
      specs.map(({ name }) => {
        const label =
          edited && name === saved?.name ? `${name} (edited)` : name;
        return make("option", { value: name, textContent: label });
      });
    const groups = [
      make(
        "optgroup",
        { label: "Defaults" },
        ...names(Object.values(defaults)),
      ),
    ];
    if (setups.saved.length > 0) {
      groups.push(make("optgroup", { label: "Saved" }, ...names(setups.saved)));
    }
    picker.replaceChildren(...groups);
    if (!saved) {
      picker.prepend(
        make("option", { value: "", textContent: "Not saved yet" }),
      );
    }
    picker.value = saved?.name ?? "";
    remove.disabled = !saved || isDefault(draft.name);
  }

  function explain({ field, message, range }: SpecError): string {
    const shown = FIELDS.find(({ path }) => path === field);
    if (!shown || !range) {
      return `${message.charAt(0).toUpperCase()}${message.slice(1)}.`;
    }
    // Lists hold numbers in their own format, so show each limit on its own.
    const [min, max] = range.map((limit) =>
      shown.path === "powertrain.gear_ratios"
        ? String(limit)
        : shown.format(limit),
    );
    return `Must be from ${min} to ${max}${unitAfter(shown)}.`;
  }

  picker.addEventListener("change", () => {
    const chosen = find(picker.value);
    if (chosen) {
      act(`Loaded ${chosen.name}.`, () => setups.setCurrent(chosen));
    }
  });

  reset.addEventListener("click", () => {
    const recommended = defaults[draft.powertrain.type];
    const kept =
      setups.saved.length > 0 ? " Your saved setups are still here." : "";
    act(`Reset to ${recommended.name}.${kept}`, () =>
      setups.setCurrent(recommended),
    );
  });

  remove.addEventListener("click", () => {
    const { name } = draft;
    act(`Deleted ${name}. Its settings are still on the page.`, () =>
      setups.remove(name),
    );
    picker.focus();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const [first] = problems().keys();
    if (first !== undefined) {
      say("Not saved. Fix the marked value first.");
      rows.get(first)?.control.focus();
      return;
    }
    const name = draft.name.trim();
    if (isDefault(name)) {
      say(`Not saved. ${name} is a default car, so give yours its own name.`);
      const row = rows.get("name");
      row?.control.focus();
      if (row?.control instanceof HTMLInputElement) row.control.select();
      return;
    }
    const spec = withPath(draft, "name", name);
    const replaced = setups.saved.some((other) => other.name === name);
    act(replaced ? `Saved ${name} again.` : `Saved ${name}.`, () =>
      setups.save(spec),
    );
  });

  draw();
  if (setups.unreadable.length > 0) {
    say(
      `${setups.unreadable.length} saved setup could not be read by this version. It has been kept.`,
    );
  }
}

/** One line of the sheet. */
function makeRow(field: Field, value: unknown, onEdit: (text: string) => void) {
  const id = field.path.replace(".", "-");
  const control = makeControl(field);
  control.id = id;
  control.value = value === undefined ? "" : field.format(value);
  control.setAttribute("aria-describedby", `${id}-hint ${id}-note`);
  control.addEventListener("input", () => onEdit(control.value));

  const note = make("p", { id: `${id}-note`, className: "note" });
  const element = make(
    "div",
    { className: Array.isArray(value) ? "row tall" : "row" },
    make("label", { htmlFor: id, textContent: field.label }),
    make(
      "span",
      { className: "value" },
      control,
      make("span", { className: "unit", textContent: field.unit }),
    ),
    make("p", {
      id: `${id}-hint`,
      className: "hint",
      textContent: field.hint,
    }),
    note,
  );

  /** `usual` is the default, for a value that has been changed from it. */
  function mark(usual: unknown, changed: boolean, problem?: string) {
    element.classList.toggle("changed", changed);
    control.setAttribute("aria-invalid", String(problem !== undefined));
    note.textContent = problem ?? (changed ? describeDefault(usual) : "");
  }

  function describeDefault(usual: unknown): string {
    if (usual === undefined) return "Default: estimated";
    if (field.control === "lines") return "Changed from the default";
    const shown =
      typeof field.control === "object"
        ? field.control.options.find(([value]) => value === usual)?.[1]
        : field.format(usual);
    return `Default: ${shown}${unitAfter(field)}`;
  }

  return { element, control, mark };
}

function makeControl({ control, step }: Field) {
  if (control === "lines")
    return make("textarea", { rows: 9, spellcheck: false });
  if (typeof control === "object") {
    return make(
      "select",
      {},
      ...control.options.map(([value, textContent]) =>
        make("option", { value, textContent }),
      ),
    );
  }
  const input = make("input", { type: control, autocomplete: "off" });
  if (step !== undefined) input.step = String(step);
  return input;
}
