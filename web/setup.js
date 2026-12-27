/* The overlay editor. Every change is saved at once and shows up live in OBS. */
"use strict";

const $ = (selector) => document.querySelector(selector);
const GRID = 5;
const SIZES = { stick: [200, 200], bar: [200, 56], button: [70, 44], hat: [110, 110], gamepad: [360, 290] };
// element type -> its inputs: [name, what to ask for, kind of input]
const SLOTS = {
  stick: { x: ["Left and right", "Move it fully to the RIGHT", "axis"],
    y: ["Up and down", "Now move it fully FORWARD (up)", "axis"] },
  bar: { value: ["Axis", "Move the axis to its MAXIMUM", "axis"] },
  button: { button: ["Button", "Press the button", "button"] },
  hat: { hat: ["D-pad", "Press any direction on the D-pad", "hat"] },
  gamepad: PAD_CONTROLS,
};
const TYPE_NAMES = { stick: "Stick", bar: "Axis bar", button: "Button", hat: "D-pad", gamepad: "Gamepad" };

const overlay = new Overlay($("#overlay"));
const profileId = new URLSearchParams(location.search).get("profile") || "";
let profile = null;       // the profile being edited
let calibration = {};     // controller id -> axis -> {low, center, high}
let devices = {};         // values as the controllers report them
let shown = {};           // the same values after calibration
let deviceShape = "";
let calibrating = null;   // [controller id, axis] of the open calibration box
let selected = new Set(); // positions in profile.elements
let detecting = null;     // {element, slot, chain, base}
let guide = null;         // matching controls one by one: {queue, total, used}
let scale = 1;
let tab = "element";      // open tab of the right panel: element, shape or colors
const openParts = new Set(["color"]); // open groups of the Colors tab
const history = [];

/* ---------- small helpers ---------- */

function make(tag, properties = {}, ...children) {
  const { dataset, ...rest } = properties;
  const element = Object.assign(document.createElement(tag), rest);
  Object.assign(element.dataset, dataset);
  element.append(...children);
  return element;
}

/** The inputs that an element can have. A gamepad only has the controls of its model. */
const slotsOf = (element) => (element.type === "gamepad" ? padSlots(element.model) : Object.keys(SLOTS[element.type]));

const chosen = () => [...selected].map((i) => profile.elements[i]);

/* ---------- saving ---------- */

let saveTimer = 0, saving = Promise.resolve();

function showStatus(text, bad = false) {
  $("#saved").textContent = text;
  $("#saved").classList.toggle("bad", bad);
}

async function send(path, data) {
  let reply;
  try {
    reply = await fetch(path, { method: "POST", body: JSON.stringify(data) });
  } catch {
    throw new Error("the Stick Overlay program is not running");
  }
  if (!reply.ok) throw new Error(await reply.text());
  return reply.json();
}

function save() {
  clearTimeout(saveTimer);
  showStatus("Saving…");
  saveTimer = setTimeout(saveNow, 150);
}

/** Send the profile now, after any save that is still under way. */
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  saving = saving.then(() => send("/profile/save", profile)).then(
    () => { showStatus("All changes saved"); return true; },
    (error) => { showStatus("Not saved: " + error.message, true); return false; });
  return saving;
}

/** Remember the current state, so that Undo can return to it. */
function remember() {
  const now = JSON.stringify(profile);
  if (history[history.length - 1] !== now) history.push(now);
  if (history.length > 100) history.shift();
}

function undo() {
  const now = JSON.stringify(profile);
  let earlier = history.pop();
  if (earlier === now) earlier = history.pop();
  if (!earlier) return;
  stopDetecting();
  profile = JSON.parse(earlier);
  selected.clear();
  changed();
}

/** Redraw the whole view. Skip the side panel while someone types in it. */
function changedView(panel = true) {
  overlay.setProfile(profile);
  showHandles();
  if (panel) showProperties();
  showMissing();
  $("#empty").hidden = profile.elements.length > 0;
}

function changed({ panel = true } = {}) {
  changedView(panel);
  save();
}

/* ---------- canvas: select, move, resize ---------- */

function fit() {
  const stage = $("#stage"), { width, height } = profile.canvas;
  scale = Math.min((stage.clientWidth - 40) / width, (stage.clientHeight - 40) / height, 1.5);
  scale = Math.max(scale, 0.05);
  Object.assign($("#canvas").style, {
    width: width + "px", height: height + "px", transform: `scale(${scale})`,
    left: (stage.clientWidth - width * scale) / 2 + "px",
    top: (stage.clientHeight - height * scale) / 2 + "px",
  });
}

function showHandles() {
  fit();
  $("#handles").replaceChildren(...profile.elements.map((element, index) => {
    const handle = make("div", { className: "handle", dataset: { index } });
    Object.assign(handle.style, { left: element.x + "px", top: element.y + "px",
      width: element.w + "px", height: element.h + "px" });
    handle.classList.toggle("selected", selected.has(index));
    if (selected.size === 1 && selected.has(index))
      handle.append(make("div", { className: "grip", title: "Drag to resize" }));
    return handle;
  }));
}

function select(indexes) {
  selected = new Set(indexes);
  showHandles();
  showProperties();
}

$("#handles").addEventListener("pointerdown", (event) => {
  const handle = event.target.closest(".handle");
  document.activeElement.blur();
  if (!handle) return select([]);
  const index = Number(handle.dataset.index);
  const resizing = event.target.className === "grip";
  if (event.shiftKey) {
    const next = new Set(selected);
    next.has(index) ? next.delete(index) : next.add(index);
    return select(next);
  }
  if (!selected.has(index)) select([index]);
  const start = chosen().map((element) => ({ element, x: element.x, y: element.y, w: element.w, h: element.h }));
  const from = { x: event.clientX, y: event.clientY };
  const snap = (value, keep) => (keep ? Math.round(value) : Math.round(value / GRID) * GRID);
  let moved = false;
  const move = (e) => {
    const dx = (e.clientX - from.x) / scale, dy = (e.clientY - from.y) / scale;
    if (!moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 3) return;
    if (!moved) remember();
    moved = true;
    for (const { element, x, y, w, h } of start) {
      if (resizing) {
        element.w = clamp(snap(w + dx, e.altKey), 10, 4000);
        element.h = clamp(snap(h + dy, e.altKey), 10, 4000);
      } else {
        element.x = clamp(snap(x + dx, e.altKey), -4000, 8000);
        element.y = clamp(snap(y + dy, e.altKey), -4000, 8000);
      }
    }
    changed();
  };
  const stop = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", stop);
    removeEventListener("pointercancel", stop);
    if (!moved && selected.size > 1) select([index]); // a plain click picks this one
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", stop);
  addEventListener("pointercancel", stop);
});

function removeSelected() {
  if (!selected.size) return;
  remember();
  stopDetecting();
  profile.elements = profile.elements.filter((_, i) => !selected.has(i));
  selected.clear();
  changed();
}

function duplicateSelected() {
  if (!selected.size) return;
  remember();
  const copies = chosen().map((element) => {
    const copy = structuredClone(element);
    copy.x += 20;
    copy.y += 20;
    return copy;
  });
  const first = profile.elements.length;
  profile.elements.push(...copies);
  selected = new Set(copies.map((_, i) => first + i));
  changed();
}

addEventListener("keydown", (event) => {
  if (event.key === "Escape") return stopDetecting();
  if (event.target.closest("input, select")) return;
  const key = event.key.toLowerCase(), command = event.ctrlKey || event.metaKey;
  const step = event.shiftKey ? 10 : 1;
  const arrow = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key];
  if (command && key === "z") undo();
  else if (command && key === "d") duplicateSelected();
  else if (key === "delete" || key === "backspace") removeSelected();
  else if (arrow && selected.size) {
    remember();
    for (const element of chosen()) {
      element.x = clamp(element.x + arrow[0], -4000, 8000);
      element.y = clamp(element.y + arrow[1], -4000, 8000);
    }
    changed();
  } else return;
  event.preventDefault();
});

/* ---------- adding ---------- */

/** First free place on the canvas, reading left to right and top to bottom. */
function freePlace(w, h) {
  const gap = 10, { width, height } = profile.canvas;
  for (let y = gap; y + h <= height; y += gap)
    for (let x = gap; x + w <= width; x += gap)
      if (!profile.elements.some((e) => x < e.x + e.w + gap && x + w + gap > e.x &&
          y < e.y + e.h + gap && y + h + gap > e.y)) return [x, y];
  return [gap, gap];
}

function addElement(type, inputs = {}, extra = {}) {
  const [w, h] = SIZES[type], [x, y] = freePlace(w, h);
  const element = {
    type, ...profile.look, x, y, w, h, label: "", tag: "", show_value: true, fit_text: true,
    align: type === "button" ? "center" : "left",
    trail: true, trail_ms: 400, vertical: false, centered: true,
    inputs: Object.fromEntries(Object.keys(SLOTS[type]).map((slot) => [slot, inputs[slot] || null])),
    ...extra,
  };
  profile.elements.push(element);
  return element;
}

const inputFrom = (device, input, invert = false) =>
  ({ device, device_name: devices[device].name, input, invert });

function addOne(type, inputs, extra) {
  remember();
  const element = addElement(type, inputs, extra);
  selected = new Set([profile.elements.length - 1]);
  changed();
  return element;
}

const isKnownPad = (id) => recognise(id, devices[id]) !== null;

/** Connect every control of a gamepad element that a known controller has. */
function matchGamepad(element, id) {
  const { model, inputs, reversed } = recognise(id, devices[id]);
  element.model = model;
  for (const slot of Object.keys(PAD_CONTROLS))
    element.inputs[slot] = inputs[slot] ? inputFrom(id, inputs[slot], !!reversed[slot]) : null;
}

/** Add a gamepad, matched to this controller or to the first known one. */
function addGamepad(id = Object.keys(devices).find(isKnownPad)) {
  stopDetecting();
  remember();
  const element = addElement("gamepad", {}, { model: "xbox", show_unused: true });
  if (id) matchGamepad(element, id);
  tab = "element";
  selected = new Set([profile.elements.length - 1]);
  changed();
}

$("#addGamepad").addEventListener("click", () => addGamepad());

function layOutController(id) {
  remember();
  const device = devices[id], first = profile.elements.length;
  let axes = Object.keys(device.axes);
  const pair = [["X", "Y"], ["LEFT X", "LEFT Y"], ["AXIS1", "AXIS2"]].find((p) => p.every((a) => axes.includes(a)));
  if (pair) {
    // Joysticks report "forward" as the low end of Y. XInput reports it as the high end.
    addElement("stick", { x: inputFrom(id, "axis:" + pair[0]),
      y: inputFrom(id, "axis:" + pair[1], pair[0] !== "LEFT X") }, { label: device.name });
    axes = axes.filter((axis) => !pair.includes(axis));
  }
  for (const axis of axes) addElement("bar", { value: inputFrom(id, "axis:" + axis) }, { label: axis });
  for (const hat of Object.keys(device.hats)) addElement("hat", { hat: inputFrom(id, "hat:" + hat) });
  selected = new Set(profile.elements.slice(first).map((_, i) => first + i));
  changed();
}

for (const button of document.querySelectorAll("[data-add]"))
  button.addEventListener("click", () => {
    const type = button.dataset.add;
    stopDetecting();
    detect(addOne(type), Object.keys(SLOTS[type])[0], true);
  });

/* ---------- detecting an input by using it ---------- */

function detect(element, slot, chain = false) {
  guide = null;
  for (const id of ["#skip", "#leaveOut"]) $(id).hidden = true;
  detecting = { element, slot, chain, base: structuredClone(devices) };
  $("#prompt span").textContent = SLOTS[element.type][slot][1] + "…";
  $("#prompt").hidden = false;
}

function stopDetecting() {
  detecting = guide = null;
  $("#prompt").hidden = true;
}

$("#cancel").addEventListener("click", stopDetecting);

function findUsedInput() {
  const { element, slot, base } = detecting, kind = SLOTS[element.type][slot][2];
  const taken = slot.endsWith("y") && element.inputs[slot.slice(0, -1) + "x"];
  let best = null, distance = 0.5;
  for (const [id, device] of Object.entries(devices)) {
    const before = base[id] || (base[id] = structuredClone(device));
    if (kind === "button" || kind === "trigger") {
      const pressed = device.pressed.find((n) => !before.pressed.includes(n));
      if (pressed && kind === "button") return inputFrom(id, "button:" + pressed);
      // Many triggers are a button too. Take that one only if no axis follows.
      if (pressed) detecting.spare ??= { input: inputFrom(id, "button:" + pressed), at: performance.now() };
      before.pressed = before.pressed.filter((n) => device.pressed.includes(n));
    }
    if (kind === "button" || kind === "hat") {
      for (const [hat, [x, y]] of Object.entries(device.hats)) {
        if (!x && !y) before.hats[hat] = [0, 0];
        if ((!x && !y) || before.hats[hat]?.some(Boolean)) continue; // still held from before
        if (kind === "hat") return inputFrom(id, "hat:" + hat);
        return inputFrom(id, `hat:${hat}:${y > 0 ? "up" : y < 0 ? "down" : x < 0 ? "left" : "right"}`);
      }
      continue;
    }
    for (const [axis, value] of Object.entries(device.axes)) {
      if (value === null) continue;
      if (before.axes[axis] === null || before.axes[axis] === undefined) before.axes[axis] = value;
      if (guide?.used.has(`${id} ${axis}`)) continue;
      if (taken && taken.device === id && taken.input === "axis:" + axis) continue;
      const change = value - before.axes[axis];
      if (Math.abs(change) > distance) {
        distance = Math.abs(change);
        best = inputFrom(id, "axis:" + axis, change < 0);
      }
    }
  }
  if (!best && detecting.spare && performance.now() - detecting.spare.at > 700) return detecting.spare.input;
  return best;
}

function checkDetection() {
  if (!detecting) return;
  if (guide && !isSettled()) return;
  const found = findUsedInput();
  if (!found) return;
  const { element, slot, chain } = detecting;
  remember();
  element.inputs[slot] = found;
  if (guide) {
    if (found.input.startsWith("axis:")) guide.used.add(`${found.device} ${found.input.slice(5)}`);
    changed();
    return nextInGuide();
  }
  if (element.type === "button" && !element.label) element.label = shortName(found.input);
  if (element.type === "bar" && !element.label) element.label = shortName(found.input);
  const slots = Object.keys(SLOTS[element.type]), next = slots[slots.indexOf(slot) + 1];
  if (chain && next) detect(element, next, true);
  else stopDetecting();
  changed();
}

/* ---------- matching the layout to the connected controllers ---------- */

const isMissing = (input) => !input || !devices[input.device];

/** Whether an element still needs its controls. A gamepad may lack some of them. */
function needsMatch({ type, inputs }) {
  const list = Object.values(inputs);
  return type === "gamepad" ? !list.some(Boolean) || list.some((input) => input && isMissing(input)) : list.some(isMissing);
}

/** Ask for the controls of these elements one after the other. */
function startGuide(elements) {
  const queue = elements.flatMap((element) => slotsOf(element).map((slot) => ({ element, slot })));
  guide = { queue, total: queue.length, used: new Set() };
  nextInGuide();
}

function nextInGuide() {
  const next = guide.queue.shift();
  if (!next) {
    stopDetecting();
    showStatus("All done. Your controls are set up.");
    return;
  }
  const { element, slot } = next;
  // Wait until everything is still, so that letting go of the last control does not count.
  detecting = { element, slot, chain: false, base: null, last: "", stillSince: performance.now() };
  select([profile.elements.indexOf(element)]);
  const name = element.type === "gamepad" ? "" : `${element.label || element.tag || TYPE_NAMES[element.type]}: `;
  $("#prompt span").textContent = `${guide.total - guide.queue.length} of ${guide.total}. ${name}${SLOTS[element.type][slot][1].replace("Now move", "Move")}…`;
  for (const id of ["#prompt", "#skip"]) $(id).hidden = false;
  $("#leaveOut").hidden = element.type === "gamepad"; // it would remove all of it
}

function isSettled() {
  if (detecting.base) return true;
  const now = JSON.stringify(Object.values(devices).map((d) => [Object.values(d.axes).map((v) => Math.round((v ?? 0) * 10)), d.pressed]));
  if (now !== detecting.last) {
    detecting.last = now;
    detecting.stillSince = performance.now();
  }
  // Give up waiting after a while: a jittery axis may never be quite still.
  detecting.asked ??= performance.now();
  if (performance.now() - detecting.stillSince < 350 && performance.now() - detecting.asked < 2500) return false;
  detecting.base = structuredClone(devices);
  return true;
}

$("#skip").addEventListener("click", nextInGuide);
$("#leaveOut").addEventListener("click", () => {
  const { element } = detecting;
  remember();
  guide.queue = guide.queue.filter((item) => item.element !== element);
  profile.elements = profile.elements.filter((item) => item !== element);
  selected.clear();
  changed();
  nextInGuide();
});

/** The controllers that were found, and what to do with the layout. Shown on the first start. */
function showStart() {
  const dialog = $("#start"), ids = Object.keys(devices);
  const missing = profile.elements.filter(needsMatch);
  const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;
  const finish = (action) => () => {
    dialog.close();
    action();
  };
  const buttons = [];
  if (ids.length && profile.elements.length)
    buttons.push(make("button", { className: "main", textContent: missing.length ? "Match my controls step by step" : "Match all controls again",
      onclick: finish(() => startGuide(missing.length ? missing : [...profile.elements])) }));
  buttons.push(make("button", { textContent: "Keep the layout as it is", onclick: finish(saveNow) }));
  if (profile.elements.length)
    buttons.push(make("button", { textContent: "Start with an empty overlay", onclick: finish(() => {
      remember();
      profile.elements = [];
      selected.clear();
      changed();
    }) }));
  dialog.replaceChildren(
    make("h2", { id: "startTitle", textContent: ids.length ? `Found ${count(ids.length, "controller")}` : "Looking for controllers…" }),
    make("p", { className: "hint", textContent: ids.length
      ? "Move or press something: the controller you use lights up. Is one missing? Plug it in and it appears here."
      : "Plug in your joystick, throttle, pedals, wheel or gamepad. It appears here by itself." }),
    make("ul", {}, ...ids.map((id) => {
      const { name, axes, button_count: pushes, hats } = devices[id];
      const parts = [count(Object.keys(axes).length, "axis").replace("axiss", "axes"), count(pushes, "button")];
      if (Object.keys(hats).length) parts.push(count(Object.keys(hats).length, "D-pad"));
      return make("li", { dataset: { device: id } }, name, make("span", { textContent: parts.join(", ") }));
    })),
    ...(!profile.elements.length ? [] : [make("p", { textContent: missing.length
      ? `${count(missing.length, "element")} of the layout ${missing.length === 1 ? "is" : "are"} not matched to your controllers yet. The editor asks for each control, and you move or press it.`
      : "The layout already fits your controllers." })]),
    make("div", { className: "row" }, ...buttons));
  if (!dialog.open) dialog.showModal();
}

/** Light up the controllers in the dialog that are being used. */
let lastValues = {};
function showActivity() {
  for (const row of document.querySelectorAll("#start[open] li")) {
    const device = devices[row.dataset.device], before = lastValues[row.dataset.device];
    if (!device) continue;
    const values = [...Object.values(device.axes).map((v) => v ?? 0), ...Object.values(device.hats).flat()];
    const pressed = device.pressed.join();
    if (!before) lastValues[row.dataset.device] = { values, pressed, until: 0 };
    else if (pressed !== before.pressed || values.some((v, i) => Math.abs(v - before.values[i]) > 0.1))
      lastValues[row.dataset.device] = { values, pressed, until: performance.now() + 700 };
    row.classList.toggle("active", performance.now() < (lastValues[row.dataset.device]?.until ?? 0));
  }
}

/* ---------- left panel: controllers ---------- */

const shortName = (input) => input.split(":").slice(1).join(" ");

function longName(input) {
  const [kind, name, direction] = input.split(":");
  return { axis: "Axis ", button: "Button ", hat: "D-pad " }[kind] + name + (direction ? " " + direction : "");
}

function showControllers() {
  const panel = $("#controllers");
  showMissing();
  panel.replaceChildren($("#missing"), make("h2", { textContent: "Your controllers" }),
    make("button", { textContent: "Check controllers", onclick: showStart }));
  const ids = Object.keys(devices);
  panel.append(make("p", { className: "hint", textContent: ids.length
    ? "Move or press something to see which input it is. Click Add, or a button number, to put it on the overlay."
    : "No controller found. Plug one in and it appears here by itself." }));
  for (const id of ids) {
    const device = devices[id];
    const box = make("div", { className: "device" }, make("h3", { textContent: device.name, title: id }),
      make("div", { className: "row" }, make("button", {
        textContent: "Lay out this controller", title: "Adds its stick, axes and D-pads", onclick: () => layOutController(id) }),
      ...(isKnownPad(id) ? [make("button", { textContent: "Add as gamepad",
        title: "Adds a drawing of this gamepad with every control in its place", onclick: () => addGamepad(id) })] : [])));
    for (const axis of Object.keys(device.axes))
      box.append(make("div", { className: "axis" }, make("span", { textContent: axis, title: axis }),
        make("div", { className: "meter" }, make("i", { dataset: { device: id, axis } })), make("output", { dataset: { device: id, axis } }),
        make("button", { textContent: "Add", ariaLabel: `Add axis ${axis}`,
          onclick: () => addOne("bar", { value: inputFrom(id, "axis:" + axis) }, { label: axis }) }),
        make("button", { textContent: "Calibrate", ariaLabel: `Calibrate axis ${axis}`,
          onclick: () => openCalibration(calibrating?.[0] === id && calibrating[1] === axis ? null : [id, axis]) })),
      ...(calibrating?.[0] === id && calibrating[1] === axis ? [calibrationBox(id, axis)] : []));
    const grid = make("div", { className: "buttons" });
    for (let n = 1; n <= device.button_count; n++)
      grid.append(make("button", { textContent: n, dataset: { device: id, number: n }, ariaLabel: `Add button ${n}`,
        onclick: () => addOne("button", { button: inputFrom(id, "button:" + n) }, { label: String(n) }) }));
    box.append(grid);
    for (const hat of Object.keys(device.hats))
      box.append(make("div", { className: "row" }, make("button", { textContent: `Add D-pad ${hat}`,
        onclick: () => addOne("hat", { hat: inputFrom(id, "hat:" + hat) }) })));
    panel.append(box);
  }
}

/** Say which controllers this profile was made for but cannot find now. */
function showMissing() {
  const missing = new Map(), indexes = [];
  profile.elements.forEach((element, index) => {
    const lost = Object.values(element.inputs).filter((input) => input && !devices[input.device]);
    for (const { device, device_name: name } of lost) missing.set(device, name);
    if (lost.length) indexes.push(index);
  });
  $("#missing").replaceChildren(...(missing.size ? [
    make("strong", { textContent: "Not connected" }),
    make("p", { textContent: `This profile also uses: ${[...missing.values()].join(", ")}.` }),
    make("p", { textContent: "Do you have other controllers? Match them to the layout one control at a time." }),
    make("div", { className: "row" },
      make("button", { textContent: "Match my controls", onclick: () => startGuide(indexes.map((i) => profile.elements[i])) }),
      make("button", { textContent: "Select them", onclick: () => select(indexes) }))] : []));
}

function showLiveValues() {
  for (const bar of document.querySelectorAll("#controllers .meter i"))
    bar.style.width = ((shown[bar.dataset.device]?.axes[bar.dataset.axis] ?? -1) + 1) * 50 + "%";
  for (const number of document.querySelectorAll("#controllers .axis output")) {
    const value = shown[number.dataset.device]?.axes[number.dataset.axis] ?? null;
    number.textContent = value === null ? "–" : signed(value);
  }
  for (const button of document.querySelectorAll("#controllers .buttons button"))
    button.classList.toggle("on", !!devices[button.dataset.device]?.pressed.includes(Number(button.dataset.number)));
}

/* ---------- calibration ---------- */

function openCalibration(target) {
  calibrating = target;
  showControllers();
  $(".calibrate")?.scrollIntoView({ block: "nearest" });
}

function calibrationBox(id, axis) {
  const problem = make("p", { className: "bad", hidden: true });
  const store = async (range) => {
    try {
      await send("/calibrate", { device: id, axis, range });
    } catch (error) {
      problem.textContent = "Not changed: " + error.message;
      problem.hidden = false;
    }
  };
  const setHere = (point) => {
    const value = devices[id]?.axes[axis] ?? null;
    if (value === null) {
      problem.textContent = "Move this axis once first.";
      problem.hidden = false;
      return;
    }
    store({ low: -1, center: null, high: 1, ...calibration[id]?.[axis], [point]: value });
  };
  const button = (text, action) => make("button", { textContent: text, onclick: action });
  return make("div", { className: "calibrate" },
    make("p", { textContent: "Stick or rudder: let go of it, then click “This is 0”." }),
    make("p", { textContent: "Throttle: move it to each end and click “Lowest” or “Highest” there. You can do this for a stick too, if it never reaches 100." }),
    make("div", { className: "row" }, button("This is 0", () => setHere("center")),
      button("Lowest", () => setHere("low")), button("Highest", () => setHere("high"))),
    problem,
    make("div", { className: "row" }, button("Reset", () => store(null)), button("Done", () => openCalibration(null))),
    make("p", { className: "hint", textContent: "Calibration belongs to the controller, so it counts in every profile." }));
}

/* ---------- right panel ---------- */

/** One labelled setting that writes to every given object. */
function field(name, targets, key, kind, limits = {}, after = null) {
  const value = targets[0][key];
  const input = make("input", { type: kind, ...limits });
  if (kind === "checkbox") input.checked = value;
  else input.value = value;
  const { min, max } = limits;
  input.addEventListener("focus", remember);
  input.addEventListener("pointerdown", remember);
  input.addEventListener("input", () => {
    let next = kind === "checkbox" ? input.checked : input.value;
    if (kind === "number" || kind === "range") {
      if (input.value === "" || !Number.isFinite(input.valueAsNumber)) return;
      next = clamp(input.valueAsNumber, min, max);
    }
    for (const target of targets) target[key] = next;
    changed({ panel: false });
    after?.();
  });
  let control = input;
  if (kind === "range") {
    const number = make("output"), unit = limits.max === 1 ? "%" : limits.max === 360 ? "°" : "";
    const show = () => (number.textContent = Math.round(input.valueAsNumber * (unit === "%" ? 100 : 1)) + unit);
    input.addEventListener("input", show);
    show();
    control = make("div", { className: "range" }, input, number);
  }
  return make("label", { className: "field" }, make("span", { textContent: name }), control);
}

function alignField(targets) {
  const names = { left: "Left", center: "Middle", right: "Right", block: "Block" };
  const buttons = Object.entries(names).map(([align, name]) => make("button", {
    textContent: name, ariaPressed: String(targets.every((target) => target.align === align)),
    title: align === "block" ? "Spread the text from edge to edge" : "",
    onclick: () => {
      remember();
      for (const target of targets) target.align = align;
      changed();
    } }));
  return make("div", {}, make("div", { textContent: "Alignment" }), make("div", { className: "choices" }, ...buttons));
}

function pollingSection(section) {
  const { polling } = profile;
  const choice = (name, realtime) => {
    const input = make("input", { type: "radio", name: "polling", checked: polling.realtime === realtime });
    input.addEventListener("change", () => {
      remember();
      polling.realtime = realtime;
      changed();
    });
    return make("label", { className: "row" }, input, name);
  };
  return section("Updates", choice("Real time", true), choice("Fewer updates, to save CPU", false),
    ...(polling.realtime ? [] : [field("Updates per second", [polling], "rate", "number", { min: 1, max: 120 }),
      make("p", { className: "hint", textContent: "Very low numbers look choppy and can miss quick button presses." })]),
    make("p", { className: "hint", textContent: "This applies in OBS. While this editor is open, controllers are always read in real time." }));
}

function slotEditor(element, slot) {
  const current = element.inputs[slot], kind = SLOTS[element.type][slot][2];
  const list = make("select", { ariaLabel: SLOTS[element.type][slot][0] }, make("option", { value: "", textContent: "Nothing yet" }));
  const key = (device, input) => JSON.stringify([device, input]);
  let found = !current;
  for (const [id, device] of Object.entries(devices)) {
    const hats = Object.keys(device.hats);
    const axes = Object.keys(device.axes).map((a) => "axis:" + a);
    const buttons = Array.from({ length: device.button_count }, (_, i) => "button:" + (i + 1));
    const inputs = {
      axis: axes,
      trigger: [...axes, ...buttons],
      button: [...buttons, ...hats.flatMap((h) => ["up", "down", "left", "right"].map((d) => `hat:${h}:${d}`))],
      hat: hats.map((h) => "hat:" + h),
    }[kind];
    list.append(make("optgroup", { label: device.name },
      ...inputs.map((input) => make("option", { value: key(id, input), textContent: longName(input) }))));
    found ||= id === current.device && inputs.includes(current.input);
  }
  if (!found) list.append(make("option", { value: key(current.device, current.input),
    textContent: `${longName(current.input)} (${current.device_name}, not connected)` }));
  list.value = current ? key(current.device, current.input) : "";
  list.addEventListener("change", () => {
    if (list.value === key(current?.device, current?.input)) return;
    remember();
    const [device, input] = list.value ? JSON.parse(list.value) : [];
    element.inputs[slot] = device ? inputFrom(device, input, !!current?.invert) : null;
    changed();
  });
  const box = make("div", { className: "slot" }, make("strong", { textContent: SLOTS[element.type][slot][0] }), list);
  const row = make("div", { className: "row" }, make("button", {
    textContent: kind === "button" || kind === "hat" ? "Press to choose" : "Move to choose",
    onclick: () => detect(element, slot) }));
  if (current && kind !== "hat") {
    const flip = make("input", { type: "checkbox", checked: current.invert });
    flip.addEventListener("change", () => {
      remember();
      element.inputs[slot].invert = flip.checked;
      changed();
    });
    row.append(make("label", {}, flip, "Reverse"));
    if (current.input.startsWith("axis:") && devices[current.device])
      row.append(make("button", { textContent: "Calibrate",
        onclick: () => openCalibration([current.device, current.input.slice(5)]) }));
  }
  box.append(row);
  return box;
}

/** The controller and the model of a gamepad element, and a list of its controls. */
function gamepadSection(element, section) {
  const used = Object.values(element.inputs).find(Boolean)?.device ?? "";
  const known = Object.keys(devices).filter(isKnownPad);
  const pick = make("select", { ariaLabel: "Controller" },
    make("option", { value: "", textContent: used && !known.includes(used) ? "Matched by hand" : "Choose a gamepad" }),
    ...known.map((id) => make("option", { value: id, textContent: devices[id].name })));
  pick.value = known.includes(used) ? used : "";
  pick.addEventListener("change", () => {
    if (!pick.value) return;
    remember();
    matchGamepad(element, pick.value);
    changed();
  });
  const model = make("select", { ariaLabel: "Drawn as" },
    ...Object.entries(GAMEPADS).map(([id, { name }]) => make("option", { value: id, textContent: name })));
  model.value = element.model;
  model.addEventListener("change", () => {
    remember();
    element.model = model.value;
    changed();
  });
  const controls = make("details", { open: openParts.has("controls") }, make("summary", { textContent: "All controls" }),
    ...slotsOf(element).map((slot) => slotEditor(element, slot)));
  controls.addEventListener("toggle", () => (controls.open ? openParts.add("controls") : openParts.delete("controls")));
  return section("Gamepad", make("label", { className: "field" }, make("span", { textContent: "Controller" }), pick),
    make("label", { className: "field" }, make("span", { textContent: "Drawn as" }), model),
    make("p", { className: "hint", textContent: "Is your gamepad not in the list, or is a control wrong? Match them one by one." }),
    make("div", { className: "row" }, make("button", { textContent: "Match step by step", onclick: () => startGuide([element]) })),
    controls);
}

/* The Shape tab */

/** What the thumbnails show: a stand-in controller in a typical position. */
const SAMPLE = { sample: { axes: { x: 0.4, y: 0.35, value: 0.3 }, pressed: [1], hats: { 1: [1, 0] } } };
const SAMPLE_INPUTS = { x: "axis:x", y: "axis:y", value: "axis:value", button: "button:1", hat: "hat:1",
  left_x: "axis:x", left_y: "axis:y", left_trigger: "axis:value", dpad: "hat:1", south: "button:1", right_bumper: "button:1" };

function thumbnail(element, shape) {
  const box = make("div", { className: "thumb" }), preview = new Overlay(box);
  const [w, h] = { stick: [76, 76], bar: [110, 50], button: [84, 44], hat: [76, 76], gamepad: [104, 76] }[element.type];
  preview.setProfile({ canvas: { width: 110, height: 76 }, elements: [{
    ...element, shape, w, h, x: (110 - w) / 2, y: (76 - h) / 2, tag: "", show_value: false, trail: false, vertical: false,
    label: element.type === "button" ? "Aa" : "", font_size: 13, opacity: 1, shadow_opacity: 0,
    outline_width: Math.min(element.outline_width, 2), radius: Math.min(element.radius, 12),
    inputs: Object.fromEntries(Object.keys(element.inputs).map((slot) =>
      [slot, { device: "sample", input: SAMPLE_INPUTS[slot] || "button:2", invert: false }])),
  }] });
  preview.setDevices(SAMPLE);
  preview.draw();
  return box;
}

function shapeTab(items, section) {
  const parts = [section("Shape", make("div", { className: "shapes" }, ...Object.entries(SHAPES).map(([id, { name }]) =>
    make("button", { ariaPressed: String(items.every((element) => element.shape === id)), onclick: () => {
      remember();
      for (const element of items) element.shape = id;
      changed();
    } }, thumbnail(items[0], id), name))))];
  if (items.every((element) => element.shape === "headup"))
    parts.push(make("p", { className: "hint", textContent: "For lines only, set the background opacity to 0 in the Colors tab." }));
  if (items.some((element) => element.type !== "gamepad" && SHAPES[element.shape].round))
    parts.push(section("Corners", field("Corner radius", items, "radius", "number", { min: 0, max: 500 })));
  return parts;
}

/* The Colors tab */

function colorsTab(items) {
  const first = items[0], limits = { min: 0, max: 1, step: 0.05 };
  const group = (part, title, fields) => {
    const swatch = make("i"), paint = () => {
      swatch.style.background = first[part + "_gradient"]
        ? `linear-gradient(${first[part + "_angle"]}deg, ${first[part]}, ${first[part + "_2"]})` : first[part];
    };
    paint();
    const box = make("details", { open: openParts.has(part) }, make("summary", {}, title, swatch), ...fields(paint));
    box.addEventListener("toggle", () => (box.open ? openParts.add(part) : openParts.delete(part)));
    return box;
  };
  /** A color with an optional second one and an angle. */
  const colored = (part, ...more) => (paint) => {
    const extra = make("div", { hidden: !first[part + "_gradient"] },
      field("Second color", items, part + "_2", "color", {}, paint),
      field("Angle", items, part + "_angle", "range", { min: 0, max: 360, step: 1 }, paint));
    return [field("Color", items, part, "color", {}, paint),
      field("Gradient", items, part + "_gradient", "checkbox", {}, () => {
        extra.hidden = !first[part + "_gradient"];
        paint();
      }), extra, ...more];
  };
  return [
    group("color", "Main color", colored("color", make("p", { className: "hint", textContent: "The marker, the filled part of a bar and pressed buttons." }))),
    group("background", "Background", colored("background", field("Opacity", items, "background_opacity", "range", limits))),
    group("outline", "Outline", colored("outline", field("Thickness", items, "outline_width", "range", { min: 0, max: 20, step: 0.5 }),
      field("Opacity", items, "outline_opacity", "range", limits))),
    group("detail", "Details", colored("detail", field("Opacity", items, "detail_opacity", "range", limits),
      make("p", { className: "hint", textContent: "Lines, scales, stripes and the empty part of a bar." }))),
    group("shadow", "Shadow", (paint) => [field("Color", items, "shadow", "color", {}, paint),
      field("Opacity", items, "shadow_opacity", "range", limits),
      field("Softness", items, "shadow_blur", "range", { min: 0, max: 100, step: 1 }),
      field("Move sideways", items, "shadow_x", "range", { min: -100, max: 100, step: 1 }),
      field("Move down", items, "shadow_y", "range", { min: -100, max: 100, step: 1 })]),
    group("text_color", "Text", (paint) => [field("Name and number", items, "text_color", "color", {}, paint),
      field("Action tag", items, "tag_color", "color")]),
    field("Whole element", items, "opacity", "range", limits),
  ];
}

/** Shown while nothing is selected. */
function profileSettings(section) {
  return [
    section("Overlay size", make("p", { className: "hint", textContent: "Use the same width and height for the Browser source in OBS." }),
      field("Width", [profile.canvas], "width", "number", { min: 50, max: 8000 }),
      field("Height", [profile.canvas], "height", "number", { min: 50, max: 8000 })),
    pollingSection(section),
    section("Tips", make("p", { className: "hint", textContent:
      "Click something on the overlay to change it. Shift-click to select several and change them together. Drag to move, and drag the blue corner to resize. Arrow keys move by one pixel." })),
  ];
}

function elementTab(items, section) {
  const one = items.length === 1 ? items[0] : null;
  const all = (type) => items.every((element) => element.type === type);
  const parts = [];
  if (one) {
    parts.push(one.type === "gamepad" ? gamepadSection(one, section) : section(TYPE_NAMES[one.type], ...Object.keys(SLOTS[one.type]).map((slot) => slotEditor(one, slot))));
    parts.push(section("Text", field("Name", items, "label", "text", { maxLength: 200 }),
      field("Action tag", items, "tag", "text", { maxLength: 200, placeholder: "What it does in the game" })));
  } else parts.push(section(`${items.length} selected`));

  parts.push(section("Text style", field("Name size", items, "font_size", "number", { min: 6, max: 200 }),
    field("Tag size", items, "tag_size", "number", { min: 6, max: 200 }),
    field("Shrink to fit", items, "fit_text", "checkbox"), alignField(items)));

  const behavior = [];
  if (all("stick") || all("bar")) behavior.push(field("Show numbers", items, "show_value", "checkbox"));
  if (all("gamepad")) behavior.push(field("Button names", items, "show_value", "checkbox"),
    field("Show controls without an input", items, "show_unused", "checkbox"));
  if (all("stick")) behavior.push(field("Trail", items, "trail", "checkbox"),
    field("Trail length (ms)", items, "trail_ms", "number", { min: 50, max: 5000, step: 50 }));
  if (all("bar")) behavior.push(field("Upright", items, "vertical", "checkbox"),
    field("Fill from center", items, "centered", "checkbox"));
  if (behavior.length) parts.push(section("Display", ...behavior));

  const place = [field("Width", items, "w", "number", { min: 10, max: 4000 }),
    field("Height", items, "h", "number", { min: 10, max: 4000 })];
  if (one) place.unshift(field("Left", items, "x", "number", { min: -4000, max: 8000 }),
    field("Top", items, "y", "number", { min: -4000, max: 8000 }));
  parts.push(section("Size and position", ...place));
  parts.push(make("div", { className: "row" },
    make("button", { textContent: "Duplicate", onclick: duplicateSelected }),
    make("button", { textContent: "Bring to front", onclick: () => {
      remember();
      profile.elements = [...profile.elements.filter((e) => !items.includes(e)), ...items];
      selected = new Set(items.map((e) => profile.elements.indexOf(e)));
      changed();
    } }),
    make("button", { textContent: "Delete", onclick: removeSelected })));
  return parts;
}

function showProperties() {
  const panel = $("#properties"), items = chosen();
  const section = (title, ...children) => make("section", {}, make("h2", { textContent: title }), ...children);
  if (!items.length) return panel.replaceChildren(...profileSettings(section));
  const names = { element: "Element", shape: "Shape", colors: "Colors" };
  const tabs = make("div", { className: "tabs", role: "tablist" }, ...Object.entries(names).map(([id, name]) =>
    make("button", { role: "tab", ariaSelected: String(tab === id), textContent: name, onclick: () => {
      tab = id;
      panel.scrollTop = 0;
      showProperties();
    } })));
  const parts = { element: elementTab, shape: shapeTab, colors: colorsTab }[tab](items, section);
  if (tab !== "element") parts.push(make("div", { className: "row" }, make("button", {
    textContent: "Use this shape, colors and text size everywhere",
    onclick: () => {
      remember();
      for (const target of [profile.look, ...profile.elements])
        for (const key of Object.keys(profile.look)) target[key] = items[0][key];
      changed();
    } })));
  panel.replaceChildren(tabs, ...parts);
}

/* ---------- profiles ---------- */

const openProfile = (id) => location.assign("/setup?profile=" + encodeURIComponent(id));

function showProfiles(profiles) {
  $("#profile").replaceChildren(...profiles.map(({ id, name }) => make("option", { value: id, textContent: name })));
  if (profile) $("#profile").value = profile.id;
  $("#delete").disabled = profiles.length < 2;
}

/** Save what is open, make a change to the list of profiles, then open the result. */
async function changeProfiles(path, data, next) {
  if (!await saveNow()) return;
  try {
    openProfile(next ?? await send(path, data));
  } catch (error) {
    showStatus("Not changed: " + error.message, true);
  }
}

$("#profile").addEventListener("change", async (event) => {
  const next = event.target.value;
  if (await saveNow()) openProfile(next);
  else event.target.value = profile.id;
});
$("#new").addEventListener("click", () => {
  const name = window.prompt("Name of the new profile, for example the game:");
  if (name?.trim()) changeProfiles("/profile/new", { name: name.trim().slice(0, 60) });
});
$("#copyProfile").addEventListener("click", () => {
  const name = window.prompt("Name of the copy:", profile.name + " copy");
  if (name?.trim()) changeProfiles("/profile/new", { name: name.trim().slice(0, 60), copy_from: profile.id });
});
$("#rename").addEventListener("click", () => {
  const name = window.prompt("New name. The OBS address stays the same.", profile.name);
  if (!name?.trim()) return;
  profile.name = name.trim().slice(0, 60);
  saveNow();
});
$("#delete").addEventListener("click", async () => {
  if (!window.confirm(`Delete the profile "${profile.name}"? This cannot be undone.`)) return;
  try {
    await send("/profile/delete", { id: profile.id });
    openProfile("");
  } catch (error) {
    showStatus("Not deleted: " + error.message, true);
  }
});

/* ---------- start ---------- */

$("#undo").addEventListener("click", undo);
$("#copy").addEventListener("click", async () => {
  const address = `${location.origin}/?profile=${profile.id}`;
  try {
    await navigator.clipboard.writeText(address);
    showStatus("Copied " + address);
  } catch {
    window.prompt("Address for the OBS Browser source:", address);
  }
});
addEventListener("resize", () => profile && fit());

let firstStart = false;
const NOT_RUNNING = "Stick Overlay is not running";

follow(`/events?editor=1&profile=${encodeURIComponent(profileId)}`, (message) => {
  devices = message.devices;
  if (message.config) {
    calibration = message.config.calibration;
    if (!profile) {
      profile = message.config.profile;
      if (!profile) return openProfile("");
      changedView();
      firstStart = message.config.first_start;
    }
    showProfiles(message.config.profiles);
  }
  if (!profile) return;
  shown = applyCalibration(devices, calibration);
  overlay.setDevices(shown);
  const shape = JSON.stringify(Object.entries(devices).map(([id, d]) => [id, d.name, Object.keys(d.axes), d.button_count, Object.keys(d.hats)]));
  if (shape !== deviceShape) {
    deviceShape = shape;
    showControllers();
    if (!document.activeElement.closest("#properties")) showProperties();
    if (firstStart || $("#start").open) showStart();
    firstStart = false;
  }
  checkDetection();
}, (live) => {
  overlay.setLive(live);
  if (!live) showStatus(NOT_RUNNING, true);
  else if ($("#saved").textContent === NOT_RUNNING) showStatus("");
});

(function frame() {
  overlay.draw();
  showLiveValues();
  showActivity();
  if (guide || detecting?.spare) checkDetection(); // these waits end without a new message
  requestAnimationFrame(frame);
})();
