// Snowman on His First Beach Job: The Melting Ice Cream Seller
// Draws one original 1024x1024 picture to /output/entry.png (or argv[2]).
// Pure Node standard library: a small rasteriser plus a PNG encoder.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const SS = 2; // supersampling factor, box-downsampled for smooth edges
const IW = W * SS;
const buf = new Uint8ClampedArray(IW * IW * 3);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

function px(x: number, y: number, c: RGB, a = 1) {
  if (x < 0 || y < 0 || x >= IW || y >= IW) return;
  const i = (y * IW + x) * 3;
  buf[i] = buf[i] * (1 - a) + c[0] * a;
  buf[i + 1] = buf[i + 1] * (1 - a) + c[1] * a;
  buf[i + 2] = buf[i + 2] * (1 - a) + c[2] * a;
}

// All shape coordinates below are in final-image (1024) units.
function rect(x: number, y: number, w: number, h: number, c: RGB, a = 1) {
  const x0 = Math.round(x * SS), x1 = Math.round((x + w) * SS);
  const y0 = Math.round(y * SS), y1 = Math.round((y + h) * SS);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) px(i, j, c, a);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, rot = 0) {
  const R = Math.max(rx, ry) + 2;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const x0 = Math.floor((cx - R) * SS), x1 = Math.ceil((cx + R) * SS);
  const y0 = Math.floor((cy - R) * SS), y1 = Math.ceil((cy + R) * SS);
  for (let j = y0; j < y1; j++) {
    for (let i = x0; i < x1; i++) {
      const dx = i / SS - cx, dy = j / SS - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) px(i, j, c, a);
    }
  }
}
const circle = (cx: number, cy: number, r: number, c: RGB, a = 1) =>
  ellipse(cx, cy, r, r, c, a);

function ring(cx: number, cy: number, rx: number, ry: number, wdt: number, c: RGB, a = 1, rot = 0) {
  const R = Math.max(rx, ry) + wdt + 2;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const x0 = Math.floor((cx - R) * SS), x1 = Math.ceil((cx + R) * SS);
  const y0 = Math.floor((cy - R) * SS), y1 = Math.ceil((cy + R) * SS);
  for (let j = y0; j < y1; j++) {
    for (let i = x0; i < x1; i++) {
      const dx = i / SS - cx, dy = j / SS - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      const d = Math.sqrt(u * u + v * v);
      if (Math.abs(d - 1) * Math.min(rx, ry) <= wdt / 2) px(i, j, c, a);
    }
  }
}

function poly(pts: [number, number][], c: RGB, a = 1) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs) * SS), x1 = Math.ceil(Math.max(...xs) * SS);
  const y0 = Math.floor(Math.min(...ys) * SS), y1 = Math.ceil(Math.max(...ys) * SS);
  for (let j = y0; j < y1; j++) {
    for (let i = x0; i < x1; i++) {
      const x = i / SS, y = j / SS;
      let inside = false;
      for (let k = 0, m = pts.length - 1; k < pts.length; m = k++) {
        const [xk, yk] = pts[k], [xm, ym] = pts[m];
        if (yk > y !== ym > y && x < ((xm - xk) * (y - yk)) / (ym - yk) + xk) inside = !inside;
      }
      if (inside) px(i, j, c, a);
    }
  }
}

function line(x1: number, y1: number, x2: number, y2: number, wdt: number, c: RGB, a = 1) {
  const pad = wdt / 2 + 2;
  const x0 = Math.floor((Math.min(x1, x2) - pad) * SS), xa = Math.ceil((Math.max(x1, x2) + pad) * SS);
  const y0 = Math.floor((Math.min(y1, y2) - pad) * SS), ya = Math.ceil((Math.max(y1, y2) + pad) * SS);
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  for (let j = y0; j < ya; j++) {
    for (let i = x0; i < xa; i++) {
      const x = i / SS, y = j / SS;
      let t = ((x - x1) * dx + (y - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = x - (x1 + t * dx), ey = y - (y1 + t * dy);
      if (ex * ex + ey * ey <= (wdt / 2) * (wdt / 2)) px(i, j, c, a);
    }
  }
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, wdt: number, c: RGB, a = 1) {
  const steps = 64;
  let prev: [number, number] | null = null;
  for (let s = 0; s <= steps; s++) {
    const t = a0 + ((a1 - a0) * s) / steps;
    const p: [number, number] = [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    if (prev) line(prev[0], prev[1], p[0], p[1], wdt, c, a);
    prev = p;
  }
}

function drop(x: number, y: number, s: number, c: RGB, a = 0.9) {
  circle(x, y + s * 0.35, s * 0.55, c, a);
  poly([[x - s * 0.5, y + s * 0.3], [x + s * 0.5, y + s * 0.3], [x, y - s]], c, a);
}

function wave(x: number, y: number, w: number, amp: number, wdt: number, c: RGB, a = 1) {
  let prev: [number, number] | null = null;
  for (let k = 0; k <= 40; k++) {
    const p: [number, number] = [x + (w * k) / 40, y + amp * Math.sin((k / 40) * Math.PI * 2)];
    if (prev) line(prev[0], prev[1], p[0], p[1], wdt, c, a);
    prev = p;
  }
}
function shimmer(x: number, y: number, h: number, c: RGB, a = 1) {
  let prev: [number, number] | null = null;
  for (let k = 0; k <= 32; k++) {
    const p: [number, number] = [x + 9 * Math.sin((k / 32) * Math.PI * 3), y - (h * k) / 32];
    if (prev) line(prev[0], prev[1], p[0], p[1], 6, c, a);
    prev = p;
  }
}

// ---------- palette ----------
const skyTop = hex("#5ec8e8"), skyBot = hex("#dff6ff");
const sun = hex("#ffd93d"), sunEdge = hex("#ffb703");
const sea = hex("#12a5b4"), seaDeep = hex("#0b7f96"), foam = hex("#ffffff");
const sand = hex("#ffe3a3"), sandShade = hex("#f4c97a");
const snow = hex("#ffffff"), snowShade = hex("#cfe8f7"), snowLine = hex("#9fc9e0");
const coal = hex("#263238"), carrot = hex("#f2762e"), carrotDark = hex("#d95d1e");
const coral = hex("#ff6b6b"), coralDark = hex("#e14b4b");
const teal = hex("#0e7c86"), tealDark = hex("#0a5a63");
const pink = hex("#ff8fab"), mint = hex("#7bd8a4"), choc = hex("#8a5a3b");
const waffle = hex("#e0a458"), waffleDark = hex("#b97e35");
const wood = hex("#7a4a2b"), straw = hex("#f2cf7e"), strawDark = hex("#d9ae4e");
const water = hex("#aee3f5"), crabRed = hex("#ef476f");

// ---------- background ----------
for (let j = 0; j < IW; j++) {
  const t = j / IW;
  const c: RGB = [
    skyTop[0] + (skyBot[0] - skyTop[0]) * Math.min(1, t * 1.6),
    skyTop[1] + (skyBot[1] - skyTop[1]) * Math.min(1, t * 1.6),
    skyTop[2] + (skyBot[2] - skyTop[2]) * Math.min(1, t * 1.6),
  ];
  for (let i = 0; i < IW; i++) px(i, j, c);
}

// sun with rays, top right: the villain of the piece
for (let k = 0; k < 12; k++) {
  const t = (k / 12) * Math.PI * 2;
  line(862 + 118 * Math.cos(t), 148 + 118 * Math.sin(t),
       862 + 158 * Math.cos(t), 148 + 158 * Math.sin(t), 13, sunEdge, 0.85);
}
circle(862, 148, 104, sunEdge);
circle(862, 148, 94, sun);
circle(830, 116, 30, hex("#ffe98a"), 0.8);

// clouds
for (const [cx, cy, s] of [[180, 130, 1], [470, 88, 0.7], [120, 262, 0.62]] as const) {
  ellipse(cx, cy, 92 * s, 34 * s, foam, 0.95);
  ellipse(cx - 48 * s, cy + 10 * s, 58 * s, 26 * s, foam, 0.95);
  ellipse(cx + 54 * s, cy + 8 * s, 64 * s, 28 * s, foam, 0.95);
  ellipse(cx + 4 * s, cy - 22 * s, 56 * s, 30 * s, foam, 0.95);
}
// seagulls
for (const [gx, gy, s] of [[330, 205, 1], [420, 250, 0.75], [640, 150, 0.8]] as const) {
  arc(gx - 20 * s, gy, 20 * s, Math.PI * 1.08, Math.PI * 1.92, 5, tealDark, 0.75);
  arc(gx + 20 * s, gy, 20 * s, Math.PI * 1.08, Math.PI * 1.92, 5, tealDark, 0.75);
}

// sea band with a wavy top edge
poly([[0, 470], [140, 448], [300, 468], [470, 446], [640, 466], [810, 448], [1024, 468],
      [1024, 660], [0, 660]], sea);
poly([[0, 560], [200, 542], [420, 562], [650, 544], [880, 562], [1024, 550],
      [1024, 660], [0, 660]], seaDeep, 0.55);
for (const [fx, fy, fw] of [[60, 512, 110], [300, 530, 130], [580, 508, 110], [820, 532, 140], [170, 592, 120], [690, 596, 130]] as const)
  wave(fx, fy, fw, 7, 6, foam, 0.55);
// sailboat, far off
poly([[902, 500], [950, 500], [940, 518], [912, 518]], coralDark);
poly([[926, 500], [926, 442], [956, 500]], foam);
poly([[921, 500], [921, 456], [898, 500]], pink);

// sand
poly([[0, 648], [180, 628], [420, 650], [680, 630], [900, 650], [1024, 638],
      [1024, 1024], [0, 1024]], sand);
for (let k = 0; k < 90; k++) {
  const x = (k * 137) % 1000 + 12, y = 680 + ((k * 89) % 320);
  ellipse(x, y, 7, 3, sandShade, 0.5);
}
// foam lip where sea meets sand
for (let x = 8; x < 1024; x += 128) wave(x, 650 + ((x * 7) % 11), 118, 6, 7, foam, 0.75);

// ---------- ice-cream cart (left) ----------
ellipse(238, 918, 190, 30, sandShade, 0.65); // shadow
// awning: coral/white striped canopy with a scalloped hem, on two poles
rect(120, 470, 13, 190, wood);
rect(352, 470, 13, 190, wood);
poly([[78, 478], [408, 478], [368, 392], [118, 392]], coral);
for (let k = 0; k < 4; k++) {
  const tx = 150 + k * 62, bx = 122 + k * 72;
  poly([[bx, 478], [bx + 36, 478], [tx + 26, 392], [tx, 392]], foam);
}
rect(112, 384, 262, 14, coralDark);
for (let k = 0; k < 9; k++) circle(96 + k * 37, 480, 19, k % 2 ? foam : coral);
rect(78, 462, 330, 12, coralDark, 0.28);
// cone sign mounted on a short pole above the canopy
rect(240, 356, 9, 34, wood);
poly([[224, 292], [266, 292], [245, 360]], waffle);
line(233, 314, 257, 314, 4, waffleDark);
line(239, 334, 251, 334, 4, waffleDark);
circle(245, 284, 35, pink);
circle(228, 264, 20, pink);
circle(262, 266, 18, pink);
circle(245, 246, 10, coralDark); // cherry
// counter
rect(104, 648, 282, 196, foam);
rect(104, 648, 282, 26, teal);
for (let k = 0; k < 5; k++) rect(124 + k * 52, 700, 30, 118, snowShade, 0.8);
rect(104, 828, 282, 16, tealDark);
// tubs of scoops on the counter
const tubs: [number, RGB][] = [[150, pink], [228, mint], [306, choc]];
for (const [tx, tc] of tubs) {
  circle(tx, 622, 34, tc);
  circle(tx - 20, 636, 20, tc);
  circle(tx + 20, 636, 20, tc);
  poly([[tx - 40, 640], [tx + 40, 640], [tx + 30, 680], [tx - 30, 680]], hex("#b8d4de"));
  rect(tx - 40, 634, 80, 9, hex("#8fb6c4"));
}
// wheels + handle
circle(168, 884, 40, coal); circle(168, 884, 17, hex("#cfd8dc"));
circle(330, 884, 40, coal); circle(330, 884, 17, hex("#cfd8dc"));

// ---------- the snowman ----------
ellipse(622, 972, 285, 46, sandShade, 0.6); // ground shadow
ellipse(622, 958, 272, 52, water, 0.95); // melt puddle he is standing in
ellipse(622, 950, 210, 38, hex("#cdeffb"), 0.9);
for (const [dx, dy, dr] of [[392, 946, 26], [856, 952, 30], [470, 982, 20], [790, 984, 22]] as const)
  ellipse(dx, dy, dr, dr * 0.42, water, 0.9);

// slumped body: three spheres, each sagging a little further right
ellipse(606, 856, 196, 138, snowShade);
ellipse(600, 846, 196, 138, snow);
ellipse(616, 682, 152, 138, snowShade);
ellipse(610, 672, 152, 138, snow);
ring(610, 672, 152, 138, 5, snowLine, 0.55);
ring(600, 846, 196, 138, 5, snowLine, 0.45);
// belly buttons peeking above the apron
circle(612, 596, 10, coal);

// apron (first-day uniform, slightly too big)
poly([[548, 618], [678, 618], [704, 826], [524, 826]], hex("#14919b"));
ellipse(614, 826, 90, 26, hex("#14919b"));
poly([[548, 618], [678, 618], [686, 684], [542, 684]], foam);
line(548, 618, 524, 826, 7, foam, 0.8);
line(678, 618, 704, 826, 7, foam, 0.8);
for (const sx of [572, 614, 656]) line(sx, 700, sx - 4, 812, 7, foam, 0.45);
rect(576, 748, 76, 58, tealDark); // pocket
rect(576, 748, 76, 12, foam, 0.8);
line(632, 748, 646, 714, 8, hex("#90a4ae")); // serving spoon in the pocket
ellipse(650, 706, 13, 17, hex("#b0bec5"), 1, 0.5);
ellipse(650, 706, 7, 11, hex("#eceff1"), 1, 0.5);
circle(562, 718, 16, sun); // blank name badge, pinned on the apron
ring(562, 718, 16, 16, 4, sunEdge);
// bow tie, big enough to read as a uniform
poly([[612, 600], [560, 576], [560, 624]], coral);
poly([[612, 600], [664, 576], [664, 624]], coral);
circle(612, 600, 12, coralDark);

// stick arms
line(486, 650, 392, 560, 13, wood); // left arm up, holding a tray
line(392, 560, 362, 516, 9, wood);
line(392, 560, 420, 522, 9, wood);
line(726, 656, 826, 716, 13, wood); // right arm out, serving
line(826, 716, 858, 690, 9, wood);
line(826, 716, 862, 726, 9, wood);

// tray of wobbling cones on the left hand
ellipse(392, 508, 92, 16, hex("#b8d4de"));
ellipse(392, 503, 92, 15, hex("#e3f0f5"));
for (const [cx, tilt, scoop] of [[336, -14, mint], [394, 4, pink], [450, 16, hex("#ffe08a")]] as const) {
  poly([[cx - 20 + tilt, 430], [cx + 20 + tilt, 430], [cx, 500]], waffle);
  line(cx - 13 + tilt * 0.7, 452, cx + 13 + tilt * 0.7, 452, 4, waffleDark);
  circle(cx + tilt, 420, 27, scoop);
  drop(cx + tilt + 20, 448, 13, scoop, 0.95); // even the tray is melting
}

// head, sliding bravely sideways
ellipse(642, 486, 118, 106, snowShade);
ellipse(634, 476, 118, 106, snow);
ring(634, 476, 118, 106, 5, snowLine, 0.5);
// straw boater, tilted
ellipse(596, 392, 128, 30, strawDark, 1, -0.16);
ellipse(596, 384, 128, 30, straw, 1, -0.16);
ellipse(600, 362, 76, 42, straw, 1, -0.16);
poly([[532, 384], [672, 360], [676, 380], [536, 404]], coral);
// face: eyes flicking up at the sun, brave grin
circle(596, 466, 13, coal); circle(600, 461, 4, foam);
circle(664, 458, 13, coal); circle(668, 453, 4, foam);
arc(596, 448, 20, Math.PI * 1.15, Math.PI * 1.75, 6, coal); // raised brow
arc(664, 442, 20, Math.PI * 1.2, Math.PI * 1.8, 6, coal);
ellipse(566, 512, 22, 13, pink, 0.75); // cheeks
ellipse(700, 500, 22, 13, pink, 0.75);
// drooping carrot nose
poly([[628, 484], [736, 512], [630, 512]], carrot);
poly([[628, 500], [700, 514], [630, 512]], carrotDark, 0.55);
line(664, 494, 660, 506, 5, carrotDark);
line(694, 502, 690, 512, 5, carrotDark);
drop(730, 528, 14, water); // a drip off the nose tip
// grin with one brave tooth
arc(630, 514, 44, Math.PI * 0.12, Math.PI * 0.82, 7, coal);
poly([[614, 550], [634, 554], [624, 572]], foam);
line(614, 550, 624, 572, 3, snowLine); line(634, 554, 624, 572, 3, snowLine);
// melt drips and flying droplets: pretending hard
drop(560, 560, 20, water);
drop(706, 552, 16, water);
drop(520, 470, 14, water, 0.85);
drop(758, 430, 15, water, 0.85);
drop(486, 742, 17, water, 0.8);
drop(742, 800, 18, water, 0.8);
// one more melt drip sliding off his cheek, still smiling through it
drop(723, 566, 13, water, 0.9);

// heat shimmer by his head
shimmer(498, 392, 92, sunEdge, 0.65);
shimmer(776, 402, 92, sunEdge, 0.65);

// the cone he is handing over, melting onto his twig fingers
poly([[824, 640], [884, 640], [854, 724]], waffle);
line(836, 664, 872, 664, 5, waffleDark);
line(844, 688, 864, 688, 5, waffleDark);
circle(854, 626, 40, pink);
circle(826, 646, 22, pink);
circle(882, 646, 22, pink);
drop(830, 676, 17, pink);
drop(876, 682, 14, pink);
circle(854, 582, 10, coralDark);

// ---------- crab customer, coin ready ----------
ellipse(884, 962, 96, 22, sandShade, 0.65);
ellipse(884, 916, 66, 44, crabRed);
ellipse(884, 928, 48, 30, hex("#ff8fab"));
line(856, 884, 846, 852, 7, crabRed); line(912, 884, 922, 852, 7, crabRed);
circle(846, 846, 14, foam); circle(922, 846, 14, foam);
circle(848, 844, 7, coal); circle(920, 844, 7, coal);
arc(884, 912, 22, Math.PI * 0.15, Math.PI * 0.85, 6, coal);
circle(798, 896, 30, crabRed); // raised claw holding the coin
circle(786, 872, 18, crabRed);
circle(782, 826, 24, sun); ring(782, 826, 24, 24, 5, sunEdge);
circle(782, 826, 13, sunEdge, 0.45);
circle(972, 900, 28, crabRed); circle(984, 878, 16, crabRed);
for (const lx of [836, 862, 906, 932]) line(lx, 950, lx - 14, 976, 8, crabRed);

// beach props
circle(138, 936, 50, foam); // beach ball
arc(138, 936, 37, Math.PI * 0.5, Math.PI * 1.5, 24, coral, 0.95);
arc(138, 936, 37, -Math.PI * 0.5, Math.PI * 0.5, 24, teal, 0.95);
circle(138, 936, 15, sun);
ring(138, 936, 50, 50, 5, hex("#d7e6ec"));
poly([[252, 968], [266, 938], [280, 968], [310, 962], [288, 982], [296, 1010],
      [266, 994], [236, 1010], [244, 982], [222, 962]], hex("#ff9f45")); // starfish
circle(266, 976, 6, coralDark);

// ---------- downsample + PNG ----------
const out = new Uint8Array(W * W * 3);
for (let j = 0; j < W; j++) {
  for (let i = 0; i < W; i++) {
    let r = 0, g = 0, b = 0;
    for (let dj = 0; dj < SS; dj++) {
      for (let di = 0; di < SS; di++) {
        const p = ((j * SS + dj) * IW + i * SS + di) * 3;
        r += buf[p]; g += buf[p + 1]; b += buf[p + 2];
      }
    }
    const q = (j * W + i) * 3, n = SS * SS;
    out[q] = r / n; out[q + 1] = g / n; out[q + 2] = b / n;
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(body));
  const all = new Uint8Array(4 + body.length + 4);
  all.set(len, 0); all.set(body, 4); all.set(crc, 4 + body.length);
  return all;
}
const ihdr = new Uint8Array(13);
{
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, W); v.setUint32(4, W);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolor
}
const raw = new Uint8Array(W * (W * 3 + 1));
for (let j = 0; j < W; j++) {
  raw[j * (W * 3 + 1)] = 0; // filter: none
  raw.set(out.subarray(j * W * 3, (j + 1) * W * 3), j * (W * 3 + 1) + 1);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

const dest = process.argv[2] ?? "/output/entry.png";
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, png);
console.log(`wrote ${dest}: ${W}x${W} PNG, ${png.length} bytes`);
