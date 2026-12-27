/*
  The visual presets. Each one decides the outline and the fixed details of an
  element, and how the moving parts look. The colors always come from the element.
*/
"use strict";

const PLAIN_FONT = '"Segoe UI", system-ui, sans-serif';
const FIXED_FONT = 'Consolas, "DejaVu Sans Mono", ui-monospace, monospace';
const TURN = Math.PI * 2;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/* ---------- colors ---------- */

function channels(hex) {
  const number = parseInt(hex.slice(1), 16);
  return [number >> 16, (number >> 8) & 255, number & 255];
}
const tint = (hex, alpha) => `rgba(${channels(hex)}, ${alpha})`;

/** Dark or light text, whichever reads better on the element's main color. */
function readableOn({ color, color_2: second, color_gradient: gradient }) {
  const light = (hex) => {
    const [red, green, blue] = channels(hex);
    return red * 0.299 + green * 0.587 + blue * 0.114;
  };
  return (gradient ? (light(color) + light(second)) / 2 : light(color)) > 140 ? "#0b0f14" : "#ffffff";
}

/**
 * Fill or line style for one part of an element: "color", "background",
 * "outline" or "detail". A gradient runs over the whole element at its angle:
 * 0 goes up, 90 goes right.
 */
function brush(pen, element, part, alpha = 1, [originX, originY] = [0, 0]) {
  alpha *= element[part + "_opacity"] ?? 1;
  if (!element[part + "_gradient"]) return tint(element[part], alpha);
  const { w, h } = element, angle = (element[part + "_angle"] * Math.PI) / 180;
  const dx = Math.sin(angle), dy = -Math.cos(angle);
  const reach = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const x = originX + w / 2, y = originY + h / 2;
  const gradient = pen.createLinearGradient(x - dx * reach, y - dy * reach, x + dx * reach, y + dy * reach);
  gradient.addColorStop(0, tint(element[part], alpha));
  gradient.addColorStop(1, tint(element[part + "_2"], alpha));
  return gradient;
}

/* ---------- drawing helpers ---------- */

/** Draw separate lines, each given as a list of points. */
function strokes(pen, lines) {
  pen.beginPath();
  for (const [[x, y], ...rest] of lines) {
    pen.moveTo(x, y);
    for (const point of rest) pen.lineTo(...point);
  }
  pen.stroke();
}

function roundBox(x, y, w, h, radius) {
  const path = new Path2D();
  path.roundRect(x, y, Math.max(0, w), Math.max(0, h), clamp(radius, 0, Math.min(w, h) / 2));
  return path;
}

function disc(pen, x, y, radius) {
  pen.beginPath();
  pen.arc(x, y, Math.max(0, radius), 0, TURN);
}

/** Slanted stripes over a rectangle. */
function hatch(pen, x, y, w, h, gap) {
  pen.save();
  pen.beginPath();
  pen.rect(x, y, w, h);
  pen.clip();
  const lines = [];
  for (let at = -h; at < w; at += gap) lines.push([[x + at, y + h], [x + at + h, y]]);
  strokes(pen, lines);
  pen.restore();
}

function corners({ left, top, right, bottom }, arm) {
  return [[left, top, 1, 1], [right, top, -1, 1], [right, bottom, -1, -1], [left, bottom, 1, -1]]
    .map(([x, y, dx, dy]) => [[x + dx * arm, y], [x, y], [x, y + dy * arm]]);
}

/** The filled part of a straight bar, between two positions from 0 to 1. */
function span({ left, top, w, h, bottom }, vertical, from, to) {
  return vertical ? [left, bottom - to * h, w, (to - from) * h] : [left + from * w, top, (to - from) * w, h];
}

/** A line across a straight bar at one position. */
function across({ left, top, right, bottom, w, h }, vertical, at, extra = 0) {
  return vertical ? [[left - extra, bottom - at * h], [right + extra, bottom - at * h]]
    : [[left + at * w, top - extra], [left + at * w, bottom + extra]];
}

function triangle(pen, dx, dy, near, far, half) {
  pen.beginPath();
  pen.moveTo(dx * far, dy * far);
  pen.lineTo(dx * near - dy * half, dy * near + dx * half);
  pen.lineTo(dx * near + dy * half, dy * near - dx * half);
  pen.closePath();
}

const plainPanel = ({ w, h }) => roundBox(0, 0, w, h, 0);
const roundPanel = ({ w, h, radius }) => roundBox(0, 0, w, h, radius);

/* ---------- the presets ---------- */

const SHAPES = {};

/** Soft rounded boxes. */
SHAPES.rounded = {
  name: "Rounded", font: PLAIN_FONT, round: true, solid: true,
  panel: roundPanel,
  decor() {},

  stickBack(pen, element, area) {
    const unit = Math.min(element.w, element.h) / 16;
    pen.lineWidth = Math.max(1, unit * 0.12);
    pen.strokeStyle = brush(pen, element, "detail", 0.45);
    strokes(pen, corners(area, unit * 1.6));
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.3);
    const lines = [];
    for (let step = -4; step <= 4; step++) {
      const mark = unit * (step === 0 ? 0.9 : step % 2 ? 0.2 : 0.4);
      const x = area.midX + (step / 8) * area.w, y = area.midY + (step / 8) * area.h;
      lines.push([[x, area.midY - mark], [x, area.midY + mark]], [[area.midX - mark, y], [area.midX + mark, y]]);
    }
    strokes(pen, lines);
  },
  stickGuide(pen, element, area, spot) {
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "color", 0.4);
    strokes(pen, [[[spot.x, area.top], [spot.x, area.bottom]], [[area.left, spot.y], [area.right, spot.y]]]);
  },
  marker(pen, element, spot, unit) {
    disc(pen, spot.x, spot.y, unit * 1.15);
    pen.fillStyle = brush(pen, element, "color", 0.25);
    pen.fill();
    pen.lineWidth = Math.max(1, unit * 0.18);
    pen.strokeStyle = pen.fillStyle = brush(pen, element, "color");
    pen.stroke();
    disc(pen, spot.x, spot.y, unit * 0.6);
    pen.fill();
  },

  barBack(pen, element, area) {
    pen.fillStyle = brush(pen, element, "detail", 0.14);
    pen.fill(roundBox(area.left, area.top, area.w, area.h, element.font_size * 0.3));
  },
  barFill(pen, element, area, { from, to }) {
    pen.save();
    pen.clip(roundBox(area.left, area.top, area.w, area.h, element.font_size * 0.3));
    pen.fillStyle = brush(pen, element, "color");
    pen.fillRect(...span(area, element.vertical, from, to));
    if (element.centered) {
      pen.lineWidth = 2;
      pen.strokeStyle = brush(pen, element, "detail", 0.6);
      strokes(pen, [across(area, element.vertical, 0.5)]);
    }
    pen.restore();
  },

  pad(pen, element, { dx, dy, unit, fill }) {
    pen.fillStyle = fill;
    triangle(pen, dx, dy, unit, unit * 2.5, unit * 0.9);
    pen.fill();
  },
};

/** A glass panel whose bright top and bottom edges fade down the sides. */
SHAPES.visor = {
  name: "Visor", font: PLAIN_FONT, round: true, solid: false,
  panel: roundPanel,
  decor(pen, element, on) {
    const { w, h } = element, radius = clamp(element.radius, 0, Math.min(w, h) / 2);
    const inner = Math.min(5, h * 0.12);
    if (element.type === "button") {
      pen.fillStyle = on ? brush(pen, element, "color", 0.75) : brush(pen, element, "detail", 0.08);
      pen.fill(roundBox(inner, inner, w - inner * 2, h - inner * 2, Math.max(2, radius - inner)));
    }
    pen.lineWidth = Math.max(1.5, Math.min(w, h) * 0.014);
    pen.strokeStyle = brush(pen, element, on ? "color" : "detail", on ? 1 : 0.85);
    const notch = Math.min(w * 0.18, 40), half = Math.min(3, w * 0.02);
    // The top and bottom edges, with a gap near the left of the top one
    strokes(pen, [[[radius, 0], [Math.max(radius, notch - half), 0]], [[Math.max(radius, notch + half), 0], [w - radius, 0]],
      [[radius, h], [w - radius, h]]]);
    // Around each corner and down the side, fainter with every step
    const drop = Math.min(h * 0.4, radius + 24), steps = 14;
    for (const [side, dx] of [[0, 1], [w, -1]])
      for (const [edge, dy] of [[0, 1], [h, -1]]) {
        const along = (t) => {
          const corner = (radius * Math.PI) / 2, at = t * (corner + Math.max(0, drop - radius));
          if (at >= corner) return [side, edge + dy * (radius + at - corner)];
          const angle = radius ? at / radius : 0;
          return [side + dx * radius * (1 - Math.sin(angle)), edge + dy * radius * (1 - Math.cos(angle))];
        };
        for (let i = 0; i < steps; i++) {
          pen.globalAlpha = (1 - i / steps) ** 1.5;
          strokes(pen, [[along(i / steps), along((i + 0.5) / steps), along((i + 1) / steps)]]);
        }
      }
    pen.globalAlpha = 1;
  },

  stickBack(pen, element, area) {
    const unit = Math.min(element.w, element.h) / 16;
    pen.fillStyle = brush(pen, element, "detail", 0.07);
    pen.fill(roundBox(area.left, area.top, area.w, area.h, element.radius * 0.7));
    pen.fillStyle = brush(pen, element, "detail", 0.35);
    for (let column = 1; column < 8; column++)
      for (let row = 1; row < 8; row++) {
        disc(pen, area.left + (column / 8) * area.w, area.top + (row / 8) * area.h, unit * (column === 4 || row === 4 ? 0.13 : 0.07));
        pen.fill();
      }
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.4);
    disc(pen, area.midX, area.midY, unit * 1.4);
    pen.stroke();
  },
  marker(pen, element, spot, unit) {
    pen.lineWidth = Math.max(1, unit * 0.16);
    pen.strokeStyle = pen.fillStyle = brush(pen, element, "color");
    disc(pen, spot.x, spot.y, unit * 1.3);
    pen.stroke();
    disc(pen, spot.x, spot.y, unit * 0.85);
    pen.fill();
  },

  barBack(pen, element, area) {
    pen.fillStyle = brush(pen, element, "detail", 0.1);
    pen.fill(roundBox(area.left, area.top, area.w, area.h, Math.min(area.w, area.h) / 2));
  },
  barFill(pen, element, area, { from, to }) {
    const inset = Math.min(area.w, area.h) * 0.2;
    const slim = { left: area.left + inset, top: area.top + inset, right: area.right - inset, bottom: area.bottom - inset,
      w: area.w - inset * 2, h: area.h - inset * 2 };
    const [x, y, w, h] = span(slim, element.vertical, from, to);
    pen.fillStyle = brush(pen, element, "color");
    pen.fill(roundBox(x, y, w, h, 100));
    if (element.centered) {
      pen.lineWidth = 2;
      pen.strokeStyle = brush(pen, element, "detail", 0.6);
      strokes(pen, [across(area, element.vertical, 0.5)]);
    }
  },

  pad(pen, element, { dx, dy, on, unit, fill }) {
    const x = dx * unit * 1.75, y = dy * unit * 1.75, half = unit * 0.82;
    pen.fillStyle = fill;
    pen.fill(roundBox(x - half, y - half, half * 2, half * 2, unit * 0.35));
    pen.translate(x, y);
    pen.lineWidth = Math.max(1, unit * 0.18);
    pen.strokeStyle = on ? readableOn(element) : tint(element.detail, 0.8 * element.detail_opacity);
    const tip = unit * 0.25, arm = unit * 0.4;
    strokes(pen, [[[-dx * tip - dy * arm, -dy * tip + dx * arm], [dx * tip, dy * tip], [-dx * tip + dy * arm, -dy * tip - dx * arm]]]);
  },
};

/** Hard-edged rows between two lines, with slanted stripes. */
SHAPES.console = {
  name: "Console", font: PLAIN_FONT, solid: true,
  panel: plainPanel,
  inset: ({ w, h }) => [Math.min(h * 0.45, w * 0.22), 0], // space for the column on the left
  decor(pen, element, on) {
    const { w, h, type } = element;
    if (type === "button") {
      const [column] = this.inset(element), dark = readableOn(element);
      pen.lineWidth = Math.max(2, h * 0.07);
      pen.strokeStyle = on ? tint(dark, 0.15) : brush(pen, element, "detail", 0.08);
      hatch(pen, column, 0, w - column, h, Math.max(8, h * 0.28));
      pen.lineWidth = 1;
      pen.strokeStyle = pen.fillStyle = on ? dark : brush(pen, element, "detail", 0.6);
      strokes(pen, [[[column, 0], [column, h]]]);
      const size = column * 0.22;
      pen.beginPath();
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) pen.lineTo(column / 2 + dx * size, h / 2 + dy * size);
      pen.closePath();
      if (on) pen.fill();
      else pen.stroke();
    }
    const thick = Math.max(1.5, Math.min(w, h) * 0.02);
    pen.fillStyle = brush(pen, element, "detail", 0.9);
    pen.fillRect(0, 0, w, thick);
    pen.fillRect(0, h - thick / 2, w, thick / 2);
  },

  stickBack(pen, element, area) {
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.14);
    const lines = [];
    for (let row = 0; row <= 8; row++) lines.push([[area.left, area.top + (row / 8) * area.h], [area.right, area.top + (row / 8) * area.h]]);
    strokes(pen, lines);
    pen.strokeStyle = brush(pen, element, "detail", 0.45);
    strokes(pen, [[[area.midX, area.top], [area.midX, area.bottom]], [[area.left, area.midY], [area.right, area.midY]]]);
  },
  stickGuide(pen, element, area, spot) {
    // The row and the column of the marker light up.
    const row = area.h / 8, column = area.w / 8;
    pen.save();
    pen.beginPath();
    pen.rect(area.left, area.top, area.w, area.h);
    pen.clip();
    pen.fillStyle = brush(pen, element, "color", 0.28);
    pen.fillRect(area.left, spot.y - row / 2, area.w, row);
    pen.fillStyle = brush(pen, element, "color", 0.12);
    pen.fillRect(spot.x - column / 2, area.top, column, area.h);
    pen.restore();
  },
  marker(pen, element, spot, unit) {
    pen.beginPath();
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) pen.lineTo(spot.x + dx * unit * 1.1, spot.y + dy * unit * 1.1);
    pen.closePath();
    pen.fillStyle = brush(pen, element, "color");
    pen.fill();
  },

  barBack(pen, element, area) {
    pen.fillStyle = brush(pen, element, "detail", 0.07);
    pen.fillRect(area.left, area.top, area.w, area.h);
    const gap = Math.max(7, Math.min(area.w, area.h) * 0.4);
    pen.lineWidth = gap * 0.4;
    pen.strokeStyle = brush(pen, element, "detail", 0.14);
    hatch(pen, area.left, area.top, area.w, area.h, gap);
  },
  barFill(pen, element, area, { from, to, position }) {
    pen.fillStyle = brush(pen, element, "color");
    pen.fillRect(...span(area, element.vertical, from, to));
    pen.lineWidth = 2;
    pen.strokeStyle = brush(pen, element, "detail", 0.9);
    strokes(pen, [across(area, element.vertical, position, 1.5), ...(element.centered ? [across(area, element.vertical, 0.5)] : [])]);
  },

  pad(pen, element, { dx, dy, on, unit, fill }) {
    const x = dx * unit * 1.8 - unit * 0.85, y = dy * unit * 1.8 - unit * 0.85, size = unit * 1.7;
    pen.fillStyle = fill;
    pen.fillRect(x, y, size, size);
    if (on) return;
    pen.lineWidth = unit * 0.18;
    pen.strokeStyle = tint(element.detail, 0.14 * element.detail_opacity);
    hatch(pen, x, y, size, size, unit * 0.5);
  },
};

/** An item slot: thin edge, a curved color patch in the corner, name at the bottom. */
SHAPES.slot = {
  name: "Slot", font: PLAIN_FONT, round: true, solid: false, footer: true,
  panel: roundPanel,
  decor(pen, element, on) {
    const { w, h, type } = element, panel = roundPanel(element);
    pen.save();
    pen.clip(panel);
    if (on) {
      pen.fillStyle = brush(pen, element, "color", 0.4);
      pen.fillRect(0, 0, w, h);
    }
    const patch = Math.min(w, h) * (on ? 1.05 : type === "button" ? 0.55 : 0.4);
    pen.beginPath();
    pen.moveTo(0, h - patch);
    pen.quadraticCurveTo(patch * 0.12, h - patch * 0.12, patch, h);
    pen.lineTo(0, h);
    pen.closePath();
    pen.fillStyle = brush(pen, element, "color", on || type !== "button" ? 1 : 0.7);
    pen.fill();
    pen.restore();
    pen.lineWidth = 1;
    pen.strokeStyle = on ? brush(pen, element, "color") : brush(pen, element, "detail", 0.35);
    pen.stroke(roundBox(0.5, 0.5, w - 1, h - 1, element.radius));
  },

  stickBack(pen, element, area) {
    const cell = { w: area.w / 5, h: area.h / 5 }, gap = Math.min(cell.w, cell.h) * 0.08;
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.25);
    for (let column = 0; column < 5; column++)
      for (let row = 0; row < 5; row++)
        pen.stroke(roundBox(area.left + column * cell.w + gap, area.top + row * cell.h + gap, cell.w - gap * 2, cell.h - gap * 2, gap * 1.6));
  },
  stickGuide(pen, element, area, spot) {
    // The cell that the marker is in lights up.
    const cell = { w: area.w / 5, h: area.h / 5 }, gap = Math.min(cell.w, cell.h) * 0.08;
    const column = clamp(Math.floor((spot.x - area.left) / cell.w), 0, 4), row = clamp(Math.floor((spot.y - area.top) / cell.h), 0, 4);
    const box = roundBox(area.left + column * cell.w + gap, area.top + row * cell.h + gap, cell.w - gap * 2, cell.h - gap * 2, gap * 1.6);
    pen.fillStyle = brush(pen, element, "color", 0.22);
    pen.fill(box);
    pen.strokeStyle = brush(pen, element, "color", 0.9);
    pen.lineWidth = 1.5;
    pen.stroke(box);
  },
  marker(pen, element, spot, unit) {
    disc(pen, spot.x, spot.y, unit * 0.75);
    pen.fillStyle = brush(pen, element, "color");
    pen.fill();
    pen.lineWidth = Math.max(1, unit * 0.15);
    pen.strokeStyle = brush(pen, element, "detail", 0.9);
    pen.stroke();
  },

  barBack(pen, element, area) {
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "detail", 0.3);
    for (const cell of this.cells(area, element.vertical)) pen.stroke(cell);
  },
  /** The cells of a bar: ten, or fewer when it is short. */
  cells(area, vertical) {
    const count = clamp(Math.floor((vertical ? area.h : area.w) / 8), 3, 10);
    return Array.from({ length: count }, (_, i) => {
      const [x, y, w, h] = span(area, vertical, i / count, (i + 1) / count);
      return roundBox(x + 1, y + 1, w - 2, h - 2, 3);
    });
  },
  barFill(pen, element, area, { from, to }) {
    const cells = new Path2D();
    for (const cell of this.cells(area, element.vertical)) cells.addPath(cell);
    pen.save();
    pen.clip(cells);
    pen.fillStyle = brush(pen, element, "color");
    pen.fillRect(...span(area, element.vertical, from, to));
    pen.restore();
  },

  pad(pen, element, { dx, dy, on, unit, fill }) {
    const size = unit * 1.6, x = dx * unit * 1.75 - size / 2, y = dy * unit * 1.75 - size / 2;
    const box = roundBox(x, y, size, size, unit * 0.25);
    pen.save();
    pen.clip(box);
    const patch = size * (on ? 2.5 : 0.5);
    pen.beginPath();
    pen.moveTo(x, y + size - patch);
    pen.quadraticCurveTo(x + patch * 0.12, y + size - patch * 0.12, x + patch, y + size);
    pen.lineTo(x, y + size);
    pen.fillStyle = fill;
    pen.fill();
    pen.restore();
    pen.lineWidth = 1;
    pen.strokeStyle = on ? fill : tint(element.detail, 0.4 * element.detail_opacity);
    pen.stroke(box);
  },
};

/** Thin line drawing, as projected on a cockpit window. */
SHAPES.headup = {
  name: "Head-up", font: FIXED_FONT, solid: true,
  panel: plainPanel,
  inset: () => [4, 4],
  decor(pen, element, on) {
    const { w, h, type } = element;
    if (type !== "button") return;
    pen.lineWidth = 1.5;
    pen.strokeStyle = on ? readableOn(element) : brush(pen, element, "detail", 0.9);
    const inset = 3, arm = Math.min(w, h) * 0.18;
    strokes(pen, [[[inset + arm, inset], [inset, inset], [inset, h - inset], [inset + arm, h - inset]],
      [[w - inset - arm, inset], [w - inset, inset], [w - inset, h - inset], [w - inset - arm, h - inset]]]);
  },

  stickBack(pen, element, area) {
    const { left, right, midX, midY, w, h } = area, tick = h * 0.05;
    pen.lineWidth = 1.5;
    pen.strokeStyle = brush(pen, element, "detail", 0.85);
    // Ladder rungs: solid above the horizon, dashed below it
    for (const step of [-1, -0.5, 0, 0.5, 1]) {
      const y = midY - (step * h) / 2, reach = w * (step ? 0.3 : 0.38), hole = w * 0.12;
      const bend = step ? Math.sign(step) * tick : tick;
      pen.setLineDash(step < 0 ? [w * 0.045, w * 0.03] : []);
      strokes(pen, [[[midX - hole, y], [midX - reach, y]], [[midX + hole, y], [midX + reach, y]]]);
      pen.setLineDash([]);
      strokes(pen, [[[midX - reach, y], [midX - reach, y + bend]], [[midX + reach, y], [midX + reach, y + bend]]]);
    }
    // Curved scales on both sides
    for (const [edge, side] of [[left, 1], [right, -1]]) {
      pen.beginPath();
      pen.moveTo(edge + side * w * 0.09, area.top);
      pen.quadraticCurveTo(edge - side * w * 0.05, midY, edge + side * w * 0.09, area.bottom);
      pen.stroke();
      strokes(pen, [area.top, area.bottom].map((y) => [[edge + side * w * 0.09, y], [edge + side * w * 0.13, y]]));
    }
  },
  marker(pen, element, spot, unit) {
    // A small aircraft seen from behind
    const { x, y } = spot;
    pen.lineWidth = Math.max(1.5, unit * 0.22);
    pen.strokeStyle = pen.fillStyle = brush(pen, element, "color");
    disc(pen, x, y, unit * 0.75);
    pen.stroke();
    strokes(pen, [[[x - unit * 0.75, y], [x - unit * 2, y]], [[x + unit * 0.75, y], [x + unit * 2, y]], [[x, y - unit * 0.75], [x, y - unit * 1.5]]]);
    disc(pen, x, y, unit * 0.2);
    pen.fill();
  },

  /** How deep the curved scale may get: a short bar gets a flatter one. */
  depth: (area, vertical) => (vertical ? Math.min(area.w, area.h * 0.5) : Math.min(area.h, area.w * 0.5)),
  /** Point on the curved scale: t from 0 to 1, out is the distance from the curve. */
  curve(area, vertical, t, out = 0) {
    const depth = this.depth(area, vertical), rise = 4 * t * (1 - t) * depth * 0.3;
    return vertical ? [area.midX - depth * 0.08 - rise + out, area.bottom - t * area.h]
      : [area.left + t * area.w, area.bottom - rise - out - 1];
  },
  curveLine(area, vertical, from, to, out) {
    return Array.from({ length: 25 }, (_, i) => this.curve(area, vertical, from + ((to - from) * i) / 24, out));
  },
  barBack(pen, element, area) {
    const { vertical } = element, thick = this.depth(area, vertical) * 0.45;
    pen.lineWidth = 1.5;
    pen.strokeStyle = brush(pen, element, "detail", 0.85);
    const lines = [this.curveLine(area, vertical, 0, 1, 0)];
    for (const [t, size] of [[0, 1], [0.25, 0.4], [0.5, element.centered ? 1 : 0.6], [0.75, 0.4], [1, 1]])
      lines.push([this.curve(area, vertical, t), this.curve(area, vertical, t, thick * size)]);
    strokes(pen, lines);
  },
  barFill(pen, element, area, { from, to, position }) {
    const { vertical } = element, thick = this.depth(area, vertical) * 0.45;
    const count = Math.max(8, Math.round((vertical ? area.h : area.w) / 9)), gap = 0.12 / count;
    pen.strokeStyle = brush(pen, element, "color");
    pen.lineWidth = thick * 0.5;
    const lines = [];
    for (let i = 0; i < count; i++) {
      const a = Math.max(from, i / count + gap), b = Math.min(to, (i + 1) / count - gap);
      if (b > a) lines.push([this.curve(area, vertical, a, thick * 0.4), this.curve(area, vertical, b, thick * 0.4)]);
    }
    if (lines.length) strokes(pen, lines);
    pen.lineWidth = 2;
    strokes(pen, [[this.curve(area, vertical, position, -1), this.curve(area, vertical, position, thick)]]);
  },

  pad(pen, element, { dx, dy, on, unit, fill }) {
    pen.lineWidth = Math.max(1.5, unit * (on ? 0.35 : 0.15));
    pen.strokeStyle = on ? fill : tint(element.detail, 0.7 * element.detail_opacity);
    const chevron = (at) => [[dx * at - dy * unit * 0.8, dy * at + dx * unit * 0.8], [dx * (at + unit * 0.7), dy * (at + unit * 0.7)],
      [dx * at + dy * unit * 0.8, dy * at - dx * unit * 0.8]];
    strokes(pen, on ? [chevron(unit * 1.2), chevron(unit * 1.9)] : [chevron(unit * 1.5)]);
    pen.lineWidth = 1.5;
    pen.strokeStyle = tint(element.detail, 0.2 * element.detail_opacity);
    disc(pen, 0, 0, unit * 0.45);
    pen.stroke();
  },
};

/** Round instruments: a radar for sticks and a dial with a needle for bars. */
SHAPES.scope = {
  name: "Scope", font: FIXED_FONT, round: true, solid: true, dial: true,
  panel: ({ w, h, radius }) => roundBox(0, 0, w, h, Math.min(radius, 6)),
  decor(pen, element, on) {
    const { w, h, type } = element;
    if (type !== "button") return;
    pen.lineWidth = 1.5;
    pen.strokeStyle = on ? tint(readableOn(element), 0.7) : brush(pen, element, "detail", 0.8);
    pen.stroke(roundBox(2.5, 2.5, w - 5, h - 5, Math.min(element.radius, 4)));
  },

  spot({ midX, midY, w, h }, x, y) {
    // A stick can reach a corner of its square, which a round scope does not have.
    const reach = Math.min(w, h) / 2, far = Math.max(1, Math.hypot(x, y));
    return { x: midX + (x / far) * reach, y: midY - (y / far) * reach };
  },
  stickBack(pen, element, { midX, midY, w, h }) {
    const reach = Math.min(w, h) / 2;
    pen.lineWidth = 1;
    for (let ring = 1; ring <= 4; ring++) {
      pen.strokeStyle = brush(pen, element, "detail", ring === 4 ? 0.8 : 0.3);
      disc(pen, midX, midY, (reach * ring) / 4);
      pen.stroke();
    }
    pen.strokeStyle = brush(pen, element, "detail", 0.3);
    strokes(pen, [0, 1, 2, 3].map((i) => {
      const x = Math.cos((i * Math.PI) / 4) * reach, y = Math.sin((i * Math.PI) / 4) * reach;
      return [[midX - x, midY - y], [midX + x, midY + y]];
    }));
  },
  stickGuide(pen, element, { midX, midY, w, h }, spot) {
    const dx = spot.x - midX, dy = spot.y - midY, distance = Math.hypot(dx, dy);
    if (distance < 1) return;
    // The beam opens as the stick moves away from the center.
    const angle = Math.atan2(dy, dx), reach = Math.min(w, h) / 2, half = 0.35 * Math.min(1, distance / reach + 0.2);
    pen.beginPath();
    pen.moveTo(midX, midY);
    pen.arc(midX, midY, distance, angle - half, angle + half);
    pen.closePath();
    pen.fillStyle = brush(pen, element, "color", 0.3);
    pen.fill();
    pen.lineWidth = 1.5;
    pen.strokeStyle = brush(pen, element, "color", 0.9);
    strokes(pen, [[[midX, midY], [spot.x, spot.y]]]);
  },
  marker(pen, element, spot, unit) {
    const half = unit * 0.6;
    pen.fillStyle = brush(pen, element, "color");
    pen.fillRect(spot.x - half, spot.y - half, half * 2, half * 2);
    pen.lineWidth = 1;
    pen.strokeStyle = brush(pen, element, "color", 0.8);
    pen.strokeRect(spot.x - half * 2, spot.y - half * 2, half * 4, half * 4);
  },

  dialAt({ midX, midY, w, h }) {
    return { x: midX, y: midY, reach: (Math.min(w, h) / 2) * 0.92 };
  },
  /** The dial turns three quarters of a circle, from bottom left to bottom right. */
  turn: (t) => Math.PI * (0.75 + 1.5 * t),
  barBack(pen, element, area) {
    const { x, y, reach } = this.dialAt(area);
    pen.lineWidth = Math.max(1, reach * 0.06);
    pen.strokeStyle = brush(pen, element, "detail", 0.75);
    pen.beginPath();
    pen.arc(x, y, reach, this.turn(0), this.turn(1));
    pen.stroke();
    strokes(pen, Array.from({ length: 9 }, (_, i) => {
      const angle = this.turn(i / 8), inside = reach * (i % 4 ? 0.88 : 0.76);
      return [[x + Math.cos(angle) * inside, y + Math.sin(angle) * inside], [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach]];
    }));
  },
  barFill(pen, element, area, { from, to, position }) {
    const { x, y, reach } = this.dialAt(area);
    pen.strokeStyle = pen.fillStyle = brush(pen, element, "color");
    pen.lineWidth = reach * 0.18;
    if (to > from) {
      pen.beginPath();
      pen.arc(x, y, reach * 0.9, this.turn(from), this.turn(to));
      pen.stroke();
    }
    const angle = this.turn(position);
    pen.lineWidth = Math.max(1.5, reach * 0.09);
    strokes(pen, [[[x, y], [x + Math.cos(angle) * reach * 0.72, y + Math.sin(angle) * reach * 0.72]]]);
    disc(pen, x, y, reach * 0.12);
    pen.fill();
  },

  pad(pen, element, { dx, dy, on, unit, fill }) {
    const angle = Math.atan2(dy, dx), half = Math.PI / 4 - 0.07;
    pen.beginPath();
    pen.arc(0, 0, unit * 2.6, angle - half, angle + half);
    pen.arc(0, 0, unit * 1.1, angle + half, angle - half, true);
    pen.closePath();
    pen.fillStyle = fill;
    pen.fill();
    pen.lineWidth = 1;
    pen.strokeStyle = on ? fill : tint(element.detail, 0.6 * element.detail_opacity);
    pen.stroke();
  },
};
