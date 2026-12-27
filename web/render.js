/* Draws a profile. Used by the OBS page and by the editor. */
"use strict";

const LINE = 1.35; // line height that leaves room for letters such as g and y

const signed = (value) => (value > 0 ? "+" : "") + Math.round(value * 100);

/* ---------- values ---------- */

/** Stretch a raw axis value so that its own low, center and high become -1, 0 and 1. */
function calibrated(value, range) {
  if (value === null || !range) return value;
  const center = range.center ?? (range.low + range.high) / 2;
  const reach = value < center ? center - range.low : range.high - center;
  return clamp((value - center) / reach, -1, 1);
}

function applyCalibration(devices, calibration) {
  const result = {};
  for (const [id, device] of Object.entries(devices)) {
    const ranges = calibration[id] || {}, axes = {};
    for (const [axis, value] of Object.entries(device.axes)) axes[axis] = calibrated(value, ranges[axis]);
    result[id] = { ...device, axes };
  }
  return result;
}

/**
 * Current value of an input. Axes give -1..1 (null before the first report),
 * buttons and single D-pad directions give true or false, D-pads give [x, y].
 */
function readInput(devices, input) {
  const device = input && devices[input.device];
  if (!device) return null;
  const [kind, name, direction] = input.input.split(":");
  if (kind === "axis") {
    const value = device.axes[name] ?? null;
    return value !== null && input.invert ? -value : value;
  }
  if (kind === "button") return device.pressed.includes(Number(name)) !== !!input.invert;
  const hat = device.hats[name];
  if (!hat || !direction) return hat || null;
  return { up: hat[1] > 0, down: hat[1] < 0, left: hat[0] < 0, right: hat[0] > 0 }[direction] !== !!input.invert;
}

/** Follow the program's updates, reconnecting for as long as the page is open. */
function follow(address, onMessage, onLive) {
  let source, timer;
  const lost = () => {
    clearTimeout(timer);
    source.close();
    onLive(false);
    timer = setTimeout(connect, 1000);
  };
  function connect() {
    source = new EventSource(address);
    source.onerror = lost;
    source.onmessage = (event) => {
      clearTimeout(timer);
      timer = setTimeout(lost, 4000);
      onLive(true);
      onMessage(JSON.parse(event.data));
    };
  }
  connect();
}

/* ---------- text ---------- */

const ruler = document.createElement("canvas").getContext("2d");

function textWidth(text, size, weight, font) {
  ruler.font = `${weight} ${size}px ${font}`;
  return ruler.measureText(text).width;
}

function add(parent, css) {
  const element = document.createElement("div");
  element.style.cssText = "position:absolute;" + css;
  parent.append(element);
  return element;
}

/**
 * Put one line of text in a space of the given width. It shrinks to fit when
 * asked to. "block" spreads the words, or the letters of a single word, from
 * edge to edge.
 */
function addText(parent, text, { left, width, place, size, weight, align, fit, font, color }) {
  let natural = textWidth(text, size, weight, font);
  if (fit && natural > width) {
    size = Math.max(5, size * (width / natural) * 0.99);
    natural = textWidth(text, size, weight, font);
  }
  let css = `left:${left}px;width:${width}px;${place};font-size:${size}px;font-weight:${weight};` +
    `line-height:${LINE};white-space:pre;overflow:hidden;color:${color};`;
  const spare = width - natural, spaces = text.split(" ").length - 1, letters = [...text].length;
  if (align !== "block" || spare <= 0)
    css += `text-align:${align === "block" ? "left" : align};text-overflow:ellipsis`;
  else if (spaces) css += `word-spacing:${spare / spaces}px`;
  else if (letters > 1) css += `letter-spacing:${spare / (letters - 1)}px`;
  else css += "text-align:center";
  const line = add(parent, css);
  line.textContent = text;
  return line;
}

/* ---------- elements ---------- */

/** Where the texts of an element go, and the space they leave for the drawing. */
function layOut(element) {
  const { type, w, h, label, tag, show_value: show, font_size: size, tag_size: tagSize } = element;
  const { footer, dial } = SHAPES[element.shape];
  const side = size * 0.7, gap = size * 0.35;
  const number = show && (type === "stick" || type === "bar");
  // A wide dial has its texts beside it instead of above and below.
  const beside = dial && type === "bar" && w > h * 1.5 && (label || tag || number) ? h : 0;
  const numberOutside = type === "stick" && !tag; // it takes the empty row of the tag
  const nameRow = label || (number && !numberOutside) ? size * LINE + gap * 1.3 : 0;
  const tagRow = tag ? tagSize * LINE + gap * 1.3 : number && numberOutside ? size * LINE + gap * 1.3 : 0;
  let top = footer ? tagRow : nameRow, bottom = footer ? nameRow : tagRow, left = side, right = w - side;
  if (beside) {
    top = bottom = 0;
    left = 0;
    right = h;
  }
  if (type === "stick") top = bottom = Math.max(top, bottom);
  if (type === "hat" || type === "stick") {
    left = Math.max(side * 0.5, Math.min(w, h) * 0.08);
    right = w - left;
  }
  const spare = Math.min(w, h) * 0.08;
  top = Math.min(Math.max(top, spare), h * 0.45);
  bottom = h - Math.min(Math.max(bottom, spare), h * 0.45);
  return {
    side, gap, number, numberOutside, beside, footer,
    area: { left, top, right, bottom, w: right - left, h: bottom - top,
      midX: (left + right) / 2, midY: (top + bottom) / 2 },
  };
}

/** Name and tag in the middle of a button, sharing its height. */
function addButtonText(box, element) {
  const { w, h, label, tag, align, fit_text: fit } = element;
  const { font, inset } = SHAPES[element.shape], [before, after] = inset ? inset(element) : [0, 0];
  const pad = Math.min(6, w * 0.08), left = pad + before, width = w - left - pad - after;
  let size = label ? element.font_size : 0, tagSize = tag ? element.tag_size : 0;
  const needed = (size + tagSize) * LINE;
  if (fit && needed > h - 2) {
    size *= (h - 2) / needed;
    tagSize *= (h - 2) / needed;
  }
  const top = (h - (size + tagSize) * LINE) / 2, common = { left, width, align, fit, font };
  const texts = [];
  if (label) texts.push([addText(box, label, { ...common, place: `top:${top}px`, size, weight: 600, color: element.text_color }), element.text_color]);
  if (tag) texts.push([addText(box, tag, { ...common, place: `top:${top + size * LINE}px`, size: tagSize, weight: 400, color: element.tag_color }), element.tag_color]);
  return texts;
}

/** Name, tag and live number around the drawing. Returns the number. */
function addFrameText(box, element, { side, gap, number, numberOutside, beside, footer }) {
  const { type, w, label, tag, align, fit_text: fit, font_size: size, tag_size: tagSize } = element;
  const { font } = SHAPES[element.shape];
  const [nameEdge, tagEdge] = footer ? ["bottom", "top"] : ["top", "bottom"];
  const numberWidth = number ? textWidth(type === "stick" ? "+100  +100" : "+100", size, 400, font) + 1 : 0;
  // Beside a dial the number has its own row, under the name.
  const room = number && !numberOutside && !beside ? numberWidth + gap : 0;
  const start = beside ? beside + gap : side;
  const left = align === "center" ? start + room : start;
  const common = { align, fit, font };
  if (label) addText(box, label, { ...common, left, width: Math.max(1, w - left - side - room),
    place: `${nameEdge}:${gap}px`, size, weight: 600, color: element.text_color });
  if (tag) addText(box, tag, { ...common, left: start, width: Math.max(1, w - start - side),
    place: `${tagEdge}:${gap}px`, size: tagSize, weight: 400, color: element.tag_color });
  if (!number) return null;
  const [numberLeft, place] = beside ? [start, `top:${gap + size * LINE}px`]
    : [w - side - numberWidth, `${numberOutside ? tagEdge : nameEdge}:${gap}px`];
  return addText(box, "", { left: numberLeft, width: beside ? Math.max(1, w - start - side) : numberWidth, place,
    size, weight: 400, align: !beside ? "right" : align === "block" ? "left" : align, fit: false,
    font, color: element.text_color });
}

const density = () => window.devicePixelRatio || 1;

/** A canvas that reaches past the element's box, so shadows are not cut off. */
function sheet({ w, h }, margin) {
  const canvas = document.createElement("canvas"), scale = density();
  canvas.width = Math.ceil((w + margin * 2) * scale);
  canvas.height = Math.ceil((h + margin * 2) * scale);
  const pen = canvas.getContext("2d");
  pen.setTransform(scale, 0, 0, scale, margin * scale, margin * scale);
  return pen;
}

/** Draws one element: a still picture of everything fixed, then what moves. */
class View {
  constructor(box, element) {
    this.element = element;
    this.shape = SHAPES[element.shape];
    this.layout = layOut(element);
    const { shadow_opacity: shadow, shadow_blur: blur, shadow_x: x, shadow_y: y, outline_width: outline } = element;
    this.margin = Math.ceil(12 + outline + (shadow ? blur + Math.max(Math.abs(x), Math.abs(y)) : 0));
    this.pen = sheet(element, this.margin);
    this.pen.canvas.style.cssText = `position:absolute;left:${-this.margin}px;top:${-this.margin}px;` +
      `width:${element.w + this.margin * 2}px;height:${element.h + this.margin * 2}px;pointer-events:none`;
    box.append(this.pen.canvas);
    this.plates = {};
    if (element.type === "button") this.texts = addButtonText(box, element);
    else this.number = addFrameText(box, element, this.layout);
    if (element.type === "gamepad") this.pad = new Gamepad(element, this.shape, this.layout.area);
    if (element.type === "stick") {
      this.trail = sheet(element, this.margin);
      this.past = []; // where the marker was: {x, y, at}
    }
  }

  get busy() {
    return this.element.type === "stick" && this.past.length > 1;
  }

  /** The fixed part: shadow, background, outline and guide lines. */
  plate(on) {
    if (this.plates[on]) return this.plates[on];
    const { element, shape, layout: { area } } = this;
    const { w, h, type } = element, pen = sheet(element, this.margin);
    const outer = this.pad ? this.pad.panel : shape.panel(element);
    if (element.shadow_opacity) {
      // A solid shape casts the shadow, then is cut out again, so that it does
      // not show through a see-through background.
      const scale = density();
      pen.save();
      pen.shadowColor = tint(element.shadow, element.shadow_opacity);
      pen.shadowBlur = element.shadow_blur * scale;
      pen.shadowOffsetX = element.shadow_x * scale;
      pen.shadowOffsetY = element.shadow_y * scale;
      pen.fillStyle = "#000";
      pen.fill(outer);
      pen.restore();
      pen.globalCompositeOperation = "destination-out";
      pen.fill(outer);
      pen.globalCompositeOperation = "source-over";
    }
    pen.fillStyle = on && shape.solid ? brush(pen, element, "color") : brush(pen, element, "background");
    pen.fill(outer);
    pen.save();
    if (this.pad) this.pad.drawFixed(pen);
    else shape.decor(pen, element, on);
    pen.restore();
    pen.save();
    if (type === "stick") shape.stickBack(pen, element, area);
    if (type === "bar") shape.barBack(pen, element, area);
    pen.restore();
    if (element.outline_width) {
      pen.lineWidth = element.outline_width;
      pen.strokeStyle = brush(pen, element, "outline");
      pen.stroke(outer);
    }
    return (this.plates[on] = pen.canvas);
  }

  drawTrail(spot, now, unit) {
    const { trail: pen, past, margin, element } = this, { w, h, trail_ms: life } = element;
    const newest = past[past.length - 1];
    if (!newest || Math.hypot(spot.x - newest.x, spot.y - newest.y) > 0.4) past.push({ ...spot, at: now });
    while (past.length && now - past[0].at > life) past.shift();
    pen.clearRect(-margin, -margin, w + margin * 2, h + margin * 2);
    pen.lineCap = "round";
    const halfway = (a, b) => [(a.x + b.x) / 2, (a.y + b.y) / 2];
    for (let i = 1; i < past.length; i++) {
      const strength = 1 - (now - past[i].at) / life;
      pen.beginPath();
      pen.moveTo(...halfway(past[i - 1], past[i]));
      pen.quadraticCurveTo(past[i].x, past[i].y, ...halfway(past[i], past[i + 1] || spot));
      pen.lineWidth = unit * (0.15 + strength * 0.5);
      // Each piece replaces what is under it, so the overlaps leave no beads.
      pen.globalCompositeOperation = "destination-out";
      pen.strokeStyle = "#000";
      pen.stroke();
      pen.globalCompositeOperation = "source-over";
      pen.strokeStyle = brush(pen, element, "color", strength * 0.75);
      pen.stroke();
    }
    this.stamp(pen.canvas);
  }

  stamp(canvas) {
    const { pen, margin } = this, { w, h } = this.element;
    pen.drawImage(canvas, -margin, -margin, w + margin * 2, h + margin * 2);
  }

  /** Redraw with these values and return the text of the live number. */
  draw(devices, now) {
    const { pen, margin, element, shape, layout: { area } } = this;
    const { type, w, h, inputs } = element;
    const on = type === "button" && readInput(devices, inputs.button) === true;
    if (type === "button") {
      if (on === this.on) return "";
      this.on = on;
      for (const [text, color] of this.texts) text.style.color = on && shape.solid ? readableOn(element) : color;
    }
    pen.clearRect(-margin, -margin, w + margin * 2, h + margin * 2);
    this.stamp(this.plate(on));
    pen.save();
    const text = this[type](devices, now, area);
    pen.restore();
    return text;
  }

  button() {
    return "";
  }

  gamepad(devices) {
    this.pad.draw(this.pen, devices);
    return "";
  }

  stick(devices, now, area) {
    const { element, shape, pen } = this;
    const x = readInput(devices, element.inputs.x) ?? 0, y = readInput(devices, element.inputs.y) ?? 0;
    const unit = Math.min(element.w, element.h) / 16;
    const spot = shape.spot ? shape.spot(area, x, y)
      : { x: area.midX + (x * area.w) / 2, y: area.midY - (y * area.h) / 2 };
    shape.stickGuide?.(pen, element, area, spot, unit);
    if (element.trail) this.drawTrail(spot, now, unit);
    shape.marker(pen, element, spot, unit);
    return `${signed(x)}  ${signed(y)}`;
  }

  bar(devices, now, area) {
    const { element, shape, pen } = this, { centered } = element;
    const known = readInput(devices, element.inputs.value);
    const position = ((known ?? (centered ? 0 : -1)) + 1) / 2;
    const [from, to] = centered ? [Math.min(0.5, position), Math.max(0.5, position)] : [0, position];
    shape.barFill(pen, element, area, { from, to, position });
    if (known === null) return "–";
    return centered ? signed(known) : Math.round(position * 100) + "%";
  }

  hat(devices, now, area) {
    const { element, shape, pen } = this;
    const [x, y] = readInput(devices, element.inputs.hat) || [0, 0];
    const unit = Math.min(area.w, area.h) * 0.17;
    for (const [dx, dy, on] of [[0, -1, y > 0], [1, 0, x > 0], [0, 1, y < 0], [-1, 0, x < 0]]) {
      pen.save();
      pen.translate(area.midX, area.midY);
      // Gradients are laid over the whole element, so the pad is placed by hand.
      shape.pad(pen, element, { dx, dy, on, unit, fill: brush(pen, element, on ? "color" : "detail", on ? 1 : 0.18, [-area.midX, -area.midY]) });
      pen.restore();
    }
    return "";
  }
}

class Overlay {
  constructor(root) {
    this.root = root;
    root.style.cssText = "position:relative;transition:opacity .3s";
    this.items = [];
    this.devices = {};
    this.stale = true;
  }

  setLive(live) {
    this.root.style.opacity = live ? 1 : 0.3;
  }

  setDevices(devices) {
    this.devices = devices;
    this.stale = true;
  }

  showMessage(text) {
    this.items = [];
    this.root.textContent = text;
    this.root.style.font = `600 18px ${PLAIN_FONT}`;
    this.root.style.color = "#ff8a7a";
  }

  setProfile({ canvas, elements }) {
    this.root.style.width = canvas.width + "px";
    this.root.style.height = canvas.height + "px";
    this.root.replaceChildren();
    this.items = elements.map((element) => {
      const { x, y, w, h, opacity, shape } = element;
      const box = add(this.root, `left:${x}px;top:${y}px;width:${w}px;height:${h}px;opacity:${opacity};` +
        `font-family:${SHAPES[shape].font}`);
      box.className = "element";
      return new View(box, element);
    });
    this.stale = true;
  }

  /** Redraw what can have changed: everything after new values, else only fading trails. */
  draw() {
    const now = performance.now(), all = this.stale;
    this.stale = false;
    for (const view of this.items) {
      if (!all && !view.busy) continue;
      const text = view.draw(this.devices, now);
      if (view.number && view.number.textContent !== text) view.number.textContent = text;
    }
  }
}
