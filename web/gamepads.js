/*
  Whole gamepads: where every control sits, how it is drawn, and which inputs of
  known controllers belong to it. Positions are on a sheet that is 1000 wide.
*/
"use strict";

/* ---------- controls ---------- */

// control -> [name, what to do when the editor asks for it, kind of input]
const PAD_CONTROLS = {
  left_x: ["Left stick, left and right", "Move the left stick fully to the RIGHT", "axis"],
  left_y: ["Left stick, up and down", "Move the left stick fully UP", "axis"],
  right_x: ["Right stick, left and right", "Move the right stick fully to the RIGHT", "axis"],
  right_y: ["Right stick, up and down", "Move the right stick fully UP", "axis"],
  left_trigger: ["Left trigger", "Pull the left trigger all the way", "trigger"],
  right_trigger: ["Right trigger", "Pull the right trigger all the way", "trigger"],
  dpad: ["D-pad", "Press any direction on the D-pad", "hat"],
  south: ["Lower face button", "Press the LOWER one of the four face buttons", "button"],
  east: ["Right face button", "Press the RIGHT one of the four face buttons", "button"],
  west: ["Left face button", "Press the LEFT one of the four face buttons", "button"],
  north: ["Upper face button", "Press the UPPER one of the four face buttons", "button"],
  left_bumper: ["Left bumper", "Press the left bumper, above the trigger", "button"],
  right_bumper: ["Right bumper", "Press the right bumper, above the trigger", "button"],
  back: ["Small button on the left", "Press the small button left of the middle", "button"],
  start: ["Small button on the right", "Press the small button right of the middle", "button"],
  home: ["Logo button", "Press the logo button in the middle", "button"],
  extra: ["Extra middle button", "Press the extra button in the middle", "button"],
  left_stick: ["Left stick click", "Press the left stick DOWN", "button"],
  right_stick: ["Right stick click", "Press the right stick DOWN", "button"],
  left_pad_x: ["Left trackpad, left and right", "Slide on the left trackpad to its RIGHT edge", "axis"],
  left_pad_y: ["Left trackpad, up and down", "Slide on the left trackpad to its UPPER edge", "axis"],
  right_pad_x: ["Right trackpad, left and right", "Slide on the right trackpad to its RIGHT edge", "axis"],
  right_pad_y: ["Right trackpad, up and down", "Slide on the right trackpad to its UPPER edge", "axis"],
  left_pad: ["Left trackpad click", "Press the left trackpad DOWN", "button"],
  right_pad: ["Right trackpad click", "Press the right trackpad DOWN", "button"],
  touchpad: ["Touchpad click", "Press the touchpad DOWN", "button"],
  l4: ["Upper left back button", "Press the upper left back button", "button"],
  r4: ["Upper right back button", "Press the upper right back button", "button"],
  l5: ["Lower left back button", "Press the lower left back button", "button"],
  r5: ["Lower right back button", "Press the lower right back button", "button"],
};

/* ---------- the gamepads ---------- */

/** The left half of an outline, from the top middle to the bottom middle, completed by its mirror image. */
function mirrored([startX, startY], curves) {
  const path = new Path2D(), flip = ([x, y]) => [1000 - x, y];
  const points = [[startX, startY]];
  path.moveTo(startX, startY);
  for (const [a, b, end] of curves) {
    path.bezierCurveTo(...a, ...b, ...end);
    points.push(end);
  }
  for (let i = curves.length - 1; i >= 0; i--) {
    const [a, b] = curves[i];
    path.bezierCurveTo(...flip(b), ...flip(a), ...flip(points[i]));
  }
  path.closePath();
  return path;
}

const face = (x, y, gap, r, [south, east, west, north]) => [
  { slot: "south", x, y: y + gap, r, text: south }, { slot: "east", x: x + gap, y, r, text: east },
  { slot: "west", x: x - gap, y, r, text: west }, { slot: "north", x, y: y - gap, r, text: north }];

/** Triggers and bumpers, left and right, in order of the sheet: [x, y, width, height] of the left one. */
const shoulders = (trigger, bumper, [lt, rt, lb, rb]) => {
  const right = ([x, y, w, h]) => [1000 - x - w, y, w, h];
  return [
    { slot: "left_trigger", box: trigger, text: lt }, { slot: "right_trigger", box: right(trigger), text: rt },
    { slot: "left_bumper", box: bumper, text: lb }, { slot: "right_bumper", box: right(bumper), text: rb }];
};
const LETTERS = ["A", "B", "X", "Y"];

const GAMEPADS = {
  xbox: {
    name: "Xbox style", height: 770,
    body: () => mirrored([500, 172], [
      [[430, 172], [390, 172], [352, 160]], [[310, 144], [250, 142], [212, 160]],
      [[150, 188], [118, 240], [98, 310]], [[68, 412], [28, 550], [28, 640]],
      [[28, 722], [76, 762], [132, 750]], [[196, 736], [222, 672], [262, 620]],
      [[292, 582], [325, 568], [366, 568]], [[420, 568], [460, 568], [500, 568]]]),
    parts: [
      ...shoulders([212, 0, 120, 78], [172, 92, 200, 42], ["LT", "RT", "LB", "RB"]),
      { slot: "left", stick: true, x: 252, y: 330, r: 74 }, { slot: "right", stick: true, x: 625, y: 470, r: 74 },
      { slot: "dpad", x: 375, y: 470, r: 72 }, ...face(748, 330, 64, 35, LETTERS),
      { slot: "back", x: 430, y: 330, r: 20, icon: "windows" }, { slot: "start", x: 570, y: 330, r: 20, icon: "menu" },
      { slot: "home", x: 500, y: 245, r: 34, icon: "power" }],
  },
  playstation: {
    name: "PlayStation style", height: 770,
    body: () => mirrored([500, 178], [
      [[440, 178], [390, 178], [345, 172]], [[300, 156], [220, 150], [180, 170]],
      [[120, 196], [96, 260], [82, 330]], [[60, 440], [32, 560], [36, 650]],
      [[40, 730], [90, 764], [140, 744]], [[196, 720], [214, 640], [250, 588]],
      [[272, 560], [310, 556], [350, 558]], [[410, 562], [450, 562], [500, 562]]]),
    parts: [
      ...shoulders([190, 0, 120, 82], [165, 96, 170, 40], ["L2", "R2", "L1", "R1"]),
      { slot: "touchpad", box: [352, 200, 296, 160], corner: 26 },
      { slot: "dpad", x: 218, y: 330, r: 74 }, ...face(782, 330, 66, 35, ["cross", "circle", "square", "triangle"]).map(
        ({ text, ...part }) => ({ ...part, icon: text })),
      { slot: "back", box: [312, 212, 22, 46], corner: 11 }, { slot: "start", box: [666, 212, 22, 46], corner: 11 },
      { slot: "left", stick: true, x: 362, y: 468, r: 74 }, { slot: "right", stick: true, x: 638, y: 468, r: 74 },
      { slot: "home", x: 500, y: 468, r: 25, icon: "power" }],
  },
  steam: {
    name: "Steam Controller", height: 800,
    body: () => mirrored([500, 168], [
      [[430, 168], [390, 168], [345, 160]], [[300, 146], [220, 142], [176, 164]],
      [[116, 194], [84, 260], [70, 340]], [[48, 460], [24, 580], [28, 676]],
      [[32, 756], [84, 794], [138, 776]], [[196, 756], [216, 706], [262, 684]],
      [[310, 662], [360, 672], [400, 672]], [[440, 672], [470, 672], [500, 672]]]),
    parts: [
      ...shoulders([190, 0, 120, 78], [165, 92, 185, 42], ["L2", "R2", "L1", "R1"]),
      { slot: "dpad", x: 196, y: 318, r: 72 }, ...face(804, 318, 62, 34, LETTERS),
      { slot: "back", x: 312, y: 222, r: 19, icon: "windows" }, { slot: "start", x: 688, y: 222, r: 19, icon: "menu" },
      { slot: "home", x: 500, y: 268, r: 32, icon: "power" }, { slot: "extra", x: 500, y: 568, r: 20, icon: "dots" },
      { slot: "left", stick: true, x: 374, y: 340, r: 72 }, { slot: "right", stick: true, x: 626, y: 340, r: 72 },
      { slot: "left_pad", pad: true, x: 364, y: 532, r: 82, corner: 20, turn: 12 },
      { slot: "right_pad", pad: true, x: 636, y: 532, r: 82, corner: 20, turn: -12 },
      { slot: "l4", box: [116, 480, 92, 44], corner: 22, text: "L4" }, { slot: "r4", box: [792, 480, 92, 44], corner: 22, text: "R4" },
      { slot: "l5", box: [94, 556, 92, 44], corner: 22, text: "L5" }, { slot: "r5", box: [814, 556, 92, 44], corner: 22, text: "R5" }],
  },
  steam2015: {
    name: "Steam Controller (2015)", height: 780,
    body: () => mirrored([500, 196], [
      [[440, 196], [400, 176], [350, 160]], [[300, 142], [220, 140], [172, 166]],
      [[104, 204], [66, 290], [56, 380]], [[40, 500], [40, 620], [66, 710]],
      [[88, 780], [160, 780], [204, 716]], [[240, 660], [270, 626], [330, 616]],
      [[390, 606], [440, 604], [500, 604]]]),
    parts: [
      ...shoulders([190, 0, 120, 78], [160, 92, 190, 42], ["LT", "RT", "LB", "RB"]),
      { slot: "left_pad", pad: true, x: 236, y: 322, r: 116, corner: 116 }, { slot: "right_pad", pad: true, x: 764, y: 322, r: 116, corner: 116 },
      { slot: "dpad", x: 236, y: 322, r: 62 },
      { slot: "left", stick: true, x: 392, y: 494, r: 70 }, ...face(608, 494, 54, 30, LETTERS),
      { slot: "back", x: 424, y: 318, r: 20, icon: "windows" }, { slot: "start", x: 576, y: 318, r: 20, icon: "menu" },
      { slot: "home", x: 500, y: 318, r: 36, icon: "power" },
      { slot: "l4", box: [84, 540, 86, 44], corner: 22, text: "LG" }, { slot: "r4", box: [830, 540, 86, 44], corner: 22, text: "RG" }],
  },
};

/** The controls that a gamepad has, in the order in which the editor lists and asks for them. */
function padSlots(model) {
  const slots = new Set(GAMEPADS[model].parts.flatMap(({ slot, stick, pad }) =>
    stick ? [slot + "_x", slot + "_y", slot + "_stick"] : pad ? [slot + "_x", slot + "_y", slot] : [slot]));
  return Object.keys(PAD_CONTROLS).filter((slot) => slots.has(slot));
}

/* ---------- drawing ---------- */

/** Small line drawings on buttons, on a square from -1 to 1. */
const ICONS = {
  menu: [[[-1, -0.7], [1, -0.7]], [[-1, 0], [1, 0]], [[-1, 0.7], [1, 0.7]]],
  windows: [[[-1, -0.9], [0.4, -0.9], [0.4, 0.4], [-1, 0.4], [-1, -0.9]], [[0.4, -0.3], [1, -0.3], [1, 0.9], [-0.4, 0.9], [-0.4, 0.4]]],
  cross: [[[-1, -1], [1, 1]], [[1, -1], [-1, 1]]],
  square: [[[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9], [-0.9, -0.9], [0.9, -0.9]]],
  triangle: [[[0, -1.05], [1.05, 0.75], [-1.05, 0.75], [0, -1.05], [1.05, 0.75]]],
};

function icon(pen, name, x, y, size) {
  pen.lineWidth = Math.max(1, size * 0.28);
  pen.lineJoin = pen.lineCap = "round";
  if (ICONS[name]) return strokes(pen, ICONS[name].map((line) => line.map(([dx, dy]) => [x + dx * size, y + dy * size])));
  if (name === "dots") {
    for (const dx of [-1, 0, 1]) {
      disc(pen, x + dx * size, y, size * 0.25);
      pen.fill();
    }
    return;
  }
  disc(pen, x, y, size);
  pen.stroke();
  if (name !== "power") return;
  disc(pen, x, y, size * 0.4);
  pen.fill();
}

/** What each preset adds to the body. The shape of the body stays the same. */
const PAD_DECOR = {
  rounded() {},
  visor(pen, element, body, { top, bottom, h }) {
    // Bright at the top and the bottom, fading towards the middle
    for (const [from, to] of [[top, top + h * 0.5], [bottom, bottom - h * 0.4]]) {
      const fade = pen.createLinearGradient(0, from, 0, to), strength = element.detail_opacity * 0.9;
      fade.addColorStop(0, tint(element.detail, strength));
      fade.addColorStop(1, tint(element.detail, 0));
      pen.lineWidth = Math.max(1.5, h * 0.008);
      pen.strokeStyle = fade;
      pen.stroke(body);
    }
  },
  console(pen, element, body, { left, top, w, h }) {
    pen.save();
    pen.clip(body);
    pen.lineWidth = Math.max(2, h * 0.016);
    pen.strokeStyle = brush(pen, element, "detail", 0.07);
    hatch(pen, left, top, w, h, Math.max(8, h * 0.06));
    pen.restore();
    pen.lineWidth = Math.max(1, h * 0.006);
    pen.strokeStyle = brush(pen, element, "detail", 0.6);
    pen.stroke(body);
  },
  slot(pen, element, body, { left, bottom, w, h }) {
    pen.save();
    pen.clip(body);
    pen.beginPath();
    pen.moveTo(left, bottom - h * 0.42);
    pen.quadraticCurveTo(left + w * 0.08, bottom - h * 0.06, left + w * 0.34, bottom);
    pen.lineTo(left, bottom);
    pen.closePath();
    pen.fillStyle = brush(pen, element, "color", 0.55);
    pen.fill();
    pen.restore();
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.4);
    pen.stroke(body);
  },
  headup(pen, element, body) {
    pen.lineWidth = 1.5;
    pen.strokeStyle = brush(pen, element, "detail", 0.9);
    pen.stroke(body);
  },
  scope(pen, element, body, { midX, midY, w }) {
    pen.save();
    pen.clip(body);
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.12);
    for (let ring = 1; ring <= 6; ring++) {
      disc(pen, midX, midY, (w * ring) / 12);
      pen.stroke();
    }
    pen.restore();
    pen.lineWidth = 1.5;
    pen.strokeStyle = brush(pen, element, "detail", 0.7);
    pen.stroke(body);
  },
};

/** One gamepad, fitted into an area of its element. */
class Gamepad {
  constructor(element, shape, area) {
    const model = GAMEPADS[element.model];
    this.element = element;
    this.shape = shape;
    const scale = (this.scale = Math.min(area.w / 1000, area.h / model.height));
    const left = area.midX - 500 * scale, top = area.midY - (model.height / 2) * scale;
    this.box = { left, top, w: 1000 * scale, h: model.height * scale, bottom: top + model.height * scale,
      midX: area.midX, midY: area.midY };
    this.sheet = new DOMMatrix([scale, 0, 0, scale, left, top]);
    this.body = this.placed(model.body());
    this.parts = model.parts.filter((part) => element.show_unused || this.inputs(part).some(Boolean)).map((part) => {
      const [bx, by, bw, bh] = part.box || [];
      const x = left + (part.x ?? bx + bw / 2) * scale, y = top + (part.y ?? by + bh / 2) * scale;
      const r = (part.r ?? Math.min(bw, bh) / 2) * scale;
      return { ...part, x, y, r, path: this.outline(part), faint: this.inputs(part).some(Boolean) ? 1 : 0.35 };
    });
    // Triggers and bumpers stick out, so they belong to the silhouette.
    this.panel = new Path2D(this.body);
    for (const { slot, path } of this.parts) if (/trigger|bumper/.test(slot)) this.panel.addPath(path);
  }

  inputs({ slot, stick, pad }) {
    const { inputs } = this.element;
    if (stick) return [inputs[slot + "_x"], inputs[slot + "_y"], inputs[slot + "_stick"]];
    return pad ? [inputs[slot + "_x"], inputs[slot + "_y"], inputs[slot]] : [inputs[slot]];
  }

  placed(path) {
    const result = new Path2D();
    result.addPath(path, this.sheet);
    return result;
  }

  outline({ slot, box, x, y, r, corner, turn, pad }) {
    if (pad) {
      const turned = new Path2D();
      turned.addPath(roundBox(-r, -r, r * 2, r * 2, corner), new DOMMatrix().translate(x, y).rotate(turn || 0));
      return this.placed(turned);
    }
    if (box) return this.placed(roundBox(...box, corner ?? (slot.endsWith("trigger") ? 30 : 18)));
    const circle = new Path2D();
    circle.arc(x, y, r, 0, TURN);
    return this.placed(circle);
  }

  /** The letter or the symbol on a control. */
  mark(pen, { text, icon: name, x, y, r }, color) {
    if (!this.element.show_value) return;
    pen.fillStyle = pen.strokeStyle = color;
    if (name) return icon(pen, name, x, y, r * 0.42);
    if (!text) return;
    pen.font = `600 ${r * (text.length > 1 ? 1.05 : 1.15)}px ${this.shape.font}`;
    pen.textAlign = "center";
    pen.textBaseline = "alphabetic";
    pen.fillText(text, x, y + r * (text.length > 1 ? 0.37 : 0.41));
  }

  /** Everything that never moves. */
  drawFixed(pen) {
    const { element, scale } = this, line = Math.max(1, 5 * scale);
    PAD_DECOR[element.shape](pen, element, this.body, this.box);
    for (const part of this.parts) {
      pen.globalAlpha = part.faint;
      if (part.slot === "dpad") continue;
      pen.fillStyle = brush(pen, element, "detail", part.stick ? 0.06 : 0.1);
      pen.fill(part.path);
      pen.lineWidth = line;
      pen.strokeStyle = brush(pen, element, "detail", part.stick || part.pad || part.slot === "touchpad" ? 0.4 : 0.55);
      pen.stroke(part.path);
      this.mark(pen, part, tint(element.text_color, 0.9));
    }
    pen.globalAlpha = 1;
  }

  draw(pen, devices) {
    for (const part of this.parts) {
      pen.globalAlpha = part.faint;
      const [first, second, third] = this.inputs(part).map((input) => readInput(devices, input));
      if (part.stick) this.drawStick(pen, part, first ?? 0, second ?? 0, third === true);
      else if (part.pad) this.drawPad(pen, part, first ?? 0, second ?? 0, third === true);
      else if (part.slot === "dpad") this.drawDpad(pen, part, first || [0, 0]);
      else if (part.slot.endsWith("trigger")) this.drawTrigger(pen, part, typeof first === "number" ? (first + 1) / 2 : Number(first === true));
      else if (first === true) this.drawPressed(pen, part);
    }
    pen.globalAlpha = 1;
  }

  drawPressed(pen, part) {
    pen.fillStyle = brush(pen, this.element, "color");
    pen.fill(part.path);
    this.mark(pen, part, readableOn(this.element));
  }

  /** The cap moves inside its ring and fills up while it is pressed down. */
  drawStick(pen, { x, y, r }, dx, dy, down) {
    const { element, shape } = this, far = Math.max(1, Math.hypot(dx, dy)), reach = r * 0.42;
    const spot = { x: x + (dx / far) * reach, y: y - (dy / far) * reach };
    disc(pen, spot.x, spot.y, r * 0.7);
    pen.fillStyle = down ? brush(pen, element, "color", 0.55) : brush(pen, element, "detail", 0.2);
    pen.fill();
    pen.lineWidth = Math.max(1, r * 0.06);
    pen.strokeStyle = down ? brush(pen, element, "color") : brush(pen, element, "detail", 0.75);
    pen.stroke();
    shape.marker(pen, element, spot, r * 0.26);
  }

  /** A trackpad shows the finger while it is touched: untouched pads report exactly 0. */
  drawPad(pen, { x, y, r, path, turn = 0 }, dx, dy, down) {
    const { element, shape } = this;
    if (down) {
      pen.fillStyle = brush(pen, element, "color", 0.5);
      pen.fill(path);
    }
    if (!dx && !dy) return;
    const angle = (turn * Math.PI) / 180, px = dx * r * 0.84, py = -dy * r * 0.84;
    shape.marker(pen, element, { x: x + px * Math.cos(angle) - py * Math.sin(angle),
      y: y + px * Math.sin(angle) + py * Math.cos(angle) }, r * 0.17);
  }

  drawTrigger(pen, part, amount) {
    if (amount < 0.005) return;
    const { x, y, path, box } = part, half = (box[3] / 2) * this.scale, wide = (box[2] / 2) * this.scale;
    pen.save();
    pen.beginPath();
    pen.rect(x - wide, y + half - half * 2 * amount, wide * 2, half * 2 * amount);
    pen.clip();
    pen.fillStyle = brush(pen, this.element, "color");
    pen.fill(path);
    this.mark(pen, part, readableOn(this.element));
    pen.restore();
  }

  drawDpad(pen, { x, y, r }, [right, up]) {
    const { element, shape } = this, unit = r / 2.6;
    for (const [dx, dy, on] of [[0, -1, up > 0], [1, 0, right > 0], [0, 1, up < 0], [-1, 0, right < 0]]) {
      pen.save();
      pen.translate(x, y);
      shape.pad(pen, element, { dx, dy, on, unit, fill: brush(pen, element, on ? "color" : "detail", on ? 1 : 0.3, [-x, -y]) });
      pen.restore();
    }
  }
}

/* ---------- which input is which, for controllers that are known ---------- */

const numbered = (slots) => Object.fromEntries(slots.map((slot, i) => [slot, `button:${i + 1}`]).filter(([slot]) => slot));

const LEFT_AND_TRIGGERS = { left_x: "axis:LEFT X", left_y: "axis:LEFT Y",
  left_trigger: "axis:LEFT TRIGGER", right_trigger: "axis:RIGHT TRIGGER", dpad: "hat:1" };
const XBOX_AXES = { ...LEFT_AND_TRIGGERS, right_x: "axis:RIGHT X", right_y: "axis:RIGHT Y" };
const PAD_AXES = { left_pad_x: "axis:LEFT PAD X", left_pad_y: "axis:LEFT PAD Y",
  right_pad_x: "axis:RIGHT PAD X", right_pad_y: "axis:RIGHT PAD Y" };
const XBOX_BUTTONS = ["south", "east", "west", "north", "left_bumper", "right_bumper", "back", "start", "left_stick", "right_stick"];

// The Y axes of these count downwards.
const DOWNWARDS = { left_y: true, right_y: true };

/** Known controllers: [id without its number, model, inputs, reversed inputs]. */
const KNOWN_PADS = [
  [/^xbox$/, "xbox", { ...XBOX_AXES, ...numbered(XBOX_BUTTONS) }],
  [/^steam-controller$/, "steam", { ...XBOX_AXES, ...PAD_AXES,
    ...numbered([...XBOX_BUTTONS, "home", "extra", "l4", "r4", "l5", "r5", "left_pad", "right_pad"]) }],
  [/^steam-controller-2015$/, "steam2015", { ...LEFT_AND_TRIGGERS, ...PAD_AXES,
    ...numbered(["south", "east", "west", "north", "left_bumper", "right_bumper", "back", "start", "left_stick", "home", "l4", "r4", "left_pad", "right_pad"]) }],
  // DualShock 4 and DualSense as Windows reports them
  [/^054c:(05c4|09cc|0ba0|0ce6|0df2)$/, "playstation", { left_x: "axis:X", left_y: "axis:Y", right_x: "axis:Z", right_y: "axis:RZ",
    left_trigger: "axis:RX", right_trigger: "axis:RY", dpad: "hat:1",
    ...numbered(["west", "south", "east", "north", "left_bumper", "right_bumper", "", "", "back", "start", "left_stick", "right_stick", "home", "touchpad"]) }, DOWNWARDS],
  // The same as Linux reports them
  [/^054c:(05c4|09cc|0ba0|0ce6|0df2)$/, "playstation", { left_x: "axis:X", left_y: "axis:Y", right_x: "axis:RX", right_y: "axis:RY",
    left_trigger: "axis:Z", right_trigger: "axis:RZ", dpad: "hat:1",
    ...numbered(["south", "east", "north", "west", "left_bumper", "right_bumper", "", "", "back", "start", "home", "left_stick", "right_stick"]) }, DOWNWARDS],
  // Xbox controllers on Linux
  [/^045e:/, "xbox", { left_x: "axis:X", left_y: "axis:Y", right_x: "axis:RX", right_y: "axis:RY",
    left_trigger: "axis:Z", right_trigger: "axis:RZ", dpad: "hat:1",
    ...numbered(["south", "east", "west", "north", "left_bumper", "right_bumper", "back", "start", "home", "left_stick", "right_stick"]) }, DOWNWARDS],
];

/** The model and the inputs of a connected gamepad, or null if it is not a known one. */
function recognise(id, device) {
  const has = (input) => {
    const [kind, name] = input.split(":");
    return kind === "axis" ? name in device.axes : kind === "hat" ? name in device.hats : Number(name) <= device.button_count;
  };
  for (const [pattern, model, inputs, reversed = {}] of KNOWN_PADS)
    if (pattern.test(id.split("#")[0]) && Object.values(inputs).every(has)) return { model, inputs, reversed };
  return null;
}
