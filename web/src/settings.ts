// The settings page: a setup sheet for every value in the car spec.
import { type Defaults, Draft } from "./draft.ts";
import { type Field, GROUPS, readPath, withPath, withUnit } from "./fields.ts";
import { make } from "./make.ts";
import type { Setups } from "./setups.ts";
import type { CarSpec, SpecError } from "./spec.ts";

interface Options {
  setups: Setups;
  /** The recommended car for each kind of powertrain. */
  defaults: Defaults;
  /** Asks the physics what is wrong with a spec, if anything. */
  check(spec: CarSpec): SpecError | undefined;
}

export interface Settings {
  /** Whether everything typed is in effect. If not, shows what isn't. */
  isReady(): boolean;
  /** Forgets anything typed that never took effect. */
  discard(): void;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const NOT_STORED =
  "This browser is blocking storage, so it will be lost when you close the page.";

export function mountSettings(
  root: HTMLElement,
  { setups, defaults, check }: Options,
): Settings {
  const edit = (spec: CarSpec) => new Draft(spec, defaults, check);
  let draft = edit(setups.current);
  let rows = new Map<string, ReturnType<typeof makeRow>>();

  const picker = make("select", { id: "setup" });
  const remove = make("button", { type: "button", textContent: "Delete" });
  const save = make("button", { type: "submit", textContent: "Save setup" });
  const reset = make("button", {
    type: "button",
    textContent: "Reset to defaults",
  });
  const message = make("span", { role: "status" });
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

  const isDefault = (name: string) =>
    Object.values(defaults).some((spec) => spec.name === name);
  const find = (name: string) =>
    [...Object.values(defaults), ...setups.saved].find(
      (spec) => spec.name === name,
    );

  function say(text: string, onUndo?: () => void) {
    message.textContent = text;
    undo.hidden = !onUndo;
    undo.onclick = () => {
      onUndo?.();
      say("Undone.");
      picker.focus();
    };
  }

  /** Reports a change that is done, and offers to undo it. */
  function report(done: string, stored: boolean, onUndo: () => void) {
    say(stored ? done : `${done} ${NOT_STORED}`, onUndo);
  }

  /** Puts another car on the page. */
  function show(next: Draft): boolean {
    draft = next;
    const stored = setups.setCurrent(draft.spec);
    draw();
    return stored;
  }

  function draw() {
    // Every control is made again, so put the keyboard back where it was.
    const focused = document.activeElement?.id;
    rows = new Map();
    sheet.replaceChildren(
      ...GROUPS.map(({ title, fields }) => {
        const shown = fields.filter(
          // A motor has no gearbox and an engine has no battery limit.
          ({ path }) =>
            !path.startsWith("powertrain.") ||
            readPath(draft.recommended, path) !== undefined,
        );
        return make(
          "section",
          {},
          make("h3", { textContent: title }),
          ...shown.map((field) => {
            const row = makeRow(field, draft.text(field.path), (text) =>
              change(field, text),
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

  function change(field: Field, text: string) {
    say("");
    draft.edit(field.path, text);
    if (!same(draft.spec, setups.current) && !setups.setCurrent(draft.spec)) {
      say(`Changed. ${NOT_STORED}`);
    }
    // Another kind of powertrain has other fields.
    if (field.path === "powertrain.type") draw();
    else update();
  }

  /** Brings the marks, notes and setup list in line with the draft. */
  function update() {
    for (const [path, row] of rows) {
      row.mark(
        path !== "name" && draft.isChanged(path),
        readPath(draft.recommended, path),
        draft.problems.get(path),
      );
    }

    const { name } = draft.spec;
    const saved = find(name);
    const options = (specs: CarSpec[]) =>
      specs.map(({ name }) =>
        make("option", { value: name, textContent: name }),
      );
    picker.replaceChildren(
      make(
        "optgroup",
        { label: "Defaults" },
        ...options(Object.values(defaults)),
      ),
    );
    if (setups.saved.length > 0) {
      picker.append(
        make("optgroup", { label: "Saved" }, ...options(setups.saved)),
      );
    }
    // An edited setup gets an entry of its own, so that the one it came from can
    // still be picked, to go back to it.
    const isEdited = draft.problems.size > 0 || !same(draft.spec, saved);
    if (isEdited) {
      const textContent = saved ? `${name} (edited)` : "Not saved yet";
      picker.prepend(make("option", { value: "", textContent }));
    }
    picker.value = isEdited ? "" : name;
    remove.disabled = !saved || isDefault(name);
  }

  /** Points out the first value that isn't in effect, if there is one. */
  function isReady(): boolean {
    const [first] = draft.problems.keys();
    if (first === undefined) return true;
    say("One value can't be used yet. Fix it, or reset to the defaults.");
    rows.get(first)?.control.focus();
    return false;
  }

  picker.addEventListener("change", () => {
    const chosen = find(picker.value);
    if (!chosen) return;
    const before = draft;
    report(`Loaded ${chosen.name}.`, show(edit(chosen)), () => show(before));
  });

  reset.addEventListener("click", () => {
    const before = draft;
    const kept =
      setups.saved.length > 0 ? " Your saved setups are still here." : "";
    const stored = show(edit(draft.recommended));
    report(`Reset to ${draft.spec.name}.${kept}`, stored, () => show(before));
  });

  remove.addEventListener("click", () => {
    const removed = find(draft.spec.name);
    if (!removed) return;
    const stored = setups.remove(removed.name);
    update();
    report(
      `Deleted ${removed.name}. Its settings are still on the page.`,
      stored,
      () => {
        setups.save(removed);
        update();
      },
    );
    picker.focus();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!isReady()) return;
    const name = draft.spec.name.trim();
    if (isDefault(name)) {
      say(`Not saved. ${name} is a default car, so give yours its own name.`);
      const control = rows.get("name")?.control;
      control?.focus();
      if (control instanceof HTMLInputElement) control.select();
      return;
    }
    const replaced = setups.saved.find((other) => other.name === name);
    const spec = withPath(draft.spec, "name", name);
    const stored = setups.save(spec);
    show(edit(spec));
    report(replaced ? `Saved ${name} again.` : `Saved ${name}.`, stored, () => {
      if (replaced) setups.save(replaced);
      else setups.remove(name);
      update();
    });
  });

  // In a form, Enter in any box presses the Save button. That suits the name,
  // but someone typing a mass doesn't mean to overwrite their setup.
  sheet.addEventListener("keydown", (event) => {
    const { target } = event;
    if (
      event.key === "Enter" &&
      target instanceof HTMLInputElement &&
      target.id !== "name"
    ) {
      event.preventDefault();
    }
  });

  // Fires when another tab saves or deletes a setup.
  addEventListener("storage", () => {
    setups.refresh();
    update();
  });

  draw();
  const count = setups.unreadable.length;
  if (count > 0) {
    say(
      `This version can't read ${count === 1 ? "one saved setup" : `${count} saved setups`}. Nothing was deleted.`,
    );
  }

  return {
    isReady,
    discard() {
      if (draft.problems.size > 0) {
        draft = edit(draft.spec);
        draw();
      }
      say("");
    },
  };
}

/** One line of the sheet. */
function makeRow(field: Field, text: string, onEdit: (text: string) => void) {
  const id = field.path.replace(".", "-");
  const control = makeControl(field);
  control.id = id;
  control.value = text;
  control.setAttribute("aria-describedby", `${id}-unit ${id}-hint ${id}-note`);
  control.addEventListener("input", () => {
    // A number box reports a half-typed number as empty, which for an optional
    // value would mean something else.
    const isHalfTyped =
      control instanceof HTMLInputElement && control.validity.badInput;
    onEdit(isHalfTyped ? "?" : control.value);
  });

  const note = make("p", {
    id: `${id}-note`,
    className: "note",
    ariaLive: "polite",
  });
  const isList = field.control === "lines" || field.path.endsWith("ratios");
  const element = make(
    "div",
    { className: isList ? "row tall" : "row" },
    make("label", { htmlFor: id, textContent: field.label }),
    make(
      "span",
      { className: "value" },
      control,
      make("span", {
        id: `${id}-unit`,
        className: "unit",
        textContent: field.unit,
      }),
    ),
    make("p", {
      id: `${id}-hint`,
      className: "hint",
      textContent: field.hint,
    }),
    note,
  );

  /** `usual` is the default, shown beside a value that has been changed. */
  function mark(isChanged: boolean, usual: unknown, problem?: string) {
    element.classList.toggle("changed", isChanged);
    control.setAttribute("aria-invalid", String(problem !== undefined));
    const text = problem ?? (isChanged ? describeDefault(usual) : "");
    // Setting it again would make a screen reader say it again.
    if (note.textContent !== text) note.textContent = text;
  }

  function describeDefault(usual: unknown): string {
    if (usual === undefined) return "Default: estimated";
    if (field.control === "lines") return "Changed from the default";
    const shown =
      typeof field.control === "object"
        ? field.control.options.find(([value]) => value === usual)?.[1]
        : field.format(usual);
    return `Default: ${withUnit(shown ?? "", field)}`;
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
