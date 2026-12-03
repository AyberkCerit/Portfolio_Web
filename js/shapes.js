/* Geometry: every character is one point that exists in two states,
   brain -> circuit board. This file only builds arrays. */
(function () {
'use strict';

/* ---------- small seeded RNG so every visit sees the same board ---------- */
let seed = 90210;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const R = (a, b) => a + (b - a) * rnd();

/* glyph classes, shared with the composite shader */
const G = { RAMP: 0, LINE: 1, BIT: 2, HASH: 3, NODE: 4, VIA: 5, DOT: 6, CELL: 7 };
/* point kinds, shared with the vertex shader */
const K = { BODY: 0, TRACE: 1, PAD: 2, CHIP: 3, COLUMN: 4 };
/* layers, top to bottom */
const L = { CHIP: 0, PARTS: 1, TOP: 2, INNER: 3, GROUND: 4, SENSOR: 5 };
const CORES = 4;                         /* activation plates inside the main chip */

const BW = 1.36, BD = 0.94;              /* board half width / half depth */
const pts = [];                          /* card points */
const add = (x, y, z, n, o) => pts.push(Object.assign({
  x, y, z, nx: n[0], ny: n[1], nz: n[2], cls: G.RAMP, lum: 0.5, acc: 0, kind: K.BODY,
  layer: L.TOP, layer2: -1, s: 0, id: 0, dx: 0, dz: 0, sz: 0.02, core: -1 }, o));

/* ---------- samplers ---------- */
function rect(cx, y, cz, hw, hd, step, n, fn) {
  const nx = Math.max(1, Math.round(hw * 2 / step)), nz = Math.max(1, Math.round(hd * 2 / step));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = cx - hw + (i + .5) / nx * hw * 2, z = cz - hd + (j + .5) / nz * hd * 2;
    const o = fn(x, z, (x - cx) / hw, (z - cz) / hd);
    if (o) add(x, y, z, n, Object.assign({ sz: step }, o));
  }
}
function walls(cx, y0, y1, cz, hw, hd, step, o) {
  const rows = Math.max(1, Math.round((y1 - y0) / step));
  for (let r = 0; r < rows; r++) {
    const y = y0 + (r + .5) / rows * (y1 - y0);
    const nx = Math.round(hw * 2 / step), nz = Math.round(hd * 2 / step);
    for (let i = 0; i < nx; i++) { const x = cx - hw + (i + .5) / nx * hw * 2;
      add(x, y, cz + hd, [0, 0, 1], Object.assign({ sz: step }, o)); add(x, y, cz - hd, [0, 0, -1], Object.assign({ sz: step }, o)); }
    for (let i = 0; i < nz; i++) { const z = cz - hd + (i + .5) / nz * hd * 2;
      add(cx + hw, y, z, [1, 0, 0], Object.assign({ sz: step }, o)); add(cx - hw, y, z, [-1, 0, 0], Object.assign({ sz: step }, o)); }
  }
}
function box(cx, y0, cz, hw, h, hd, step, top, side) {
  rect(cx, y0 + h, cz, hw, hd, step, [0, 1, 0], (x, z, u, v) => Object.assign({}, top, typeof top.fn === 'function' ? top.fn(u, v) : null));
  walls(cx, y0, y0 + h, cz, hw, hd, step, side || top);
}
function cylinder(cx, y0, cz, r, h, step, o) {
  const n = Math.max(8, Math.round(Math.PI * 2 * r / step)), rows = Math.max(2, Math.round(h / step));
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    for (let k = 0; k < rows; k++) add(cx + c * r, y0 + (k + .5) / rows * h, cz + s * r, [c, 0, s], Object.assign({ sz: step }, o)); }
  rect(cx, y0 + h, cz, r, r, step, [0, 1, 0], (x, z, u, v) => u * u + v * v <= 1
    ? Object.assign({}, o, { lum: Math.abs(u + v) < .28 ? .25 : .85 }) : null);
}

/* ---------- 45 degree routing ---------- */
function route(a, b, bias) {
  const dx = b[0] - a[0], dz = b[1] - a[1], ax = Math.abs(dx), az = Math.abs(dz), d = Math.min(ax, az);
  const sx = Math.sign(dx), sz = Math.sign(dz), p = [a];
  if (ax > az) { const l = (ax - d) * bias; p.push([a[0] + sx * l, a[1]], [a[0] + sx * (l + d), b[1]]); }
  else { const l = (az - d) * bias; p.push([a[0], a[1] + sz * l], [b[0], a[1] + sz * (l + d)]); }
  p.push(b);
  return p.filter((q, i) => !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > 1e-4);
}
let traceId = 0;
const nodes = [];                        /* pads and vias on the board */
function node(x, z, layer, y, r) {
  const n = { x, z, layer, y, r };
  nodes.push(n); return n;
}
function trace(n0, n1, layer, y, bias, o) {
  const id = traceId++, a = [n0.x, n0.z], b = [n1.x, n1.z], p = route(a, b, bias);
  let len = 0; const seg = [];
  for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); seg.push([p[i - 1], p[i], len, l]); len += l; }
  const step = .0125;
  for (const [q, r, l0, l] of seg) {
    const n = Math.max(2, Math.ceil(l / step));
    for (let i = 0; i < n; i++) {
      const u = (i + .5) / n, s = (l0 + l * u) / len;
      add(q[0] + (r[0] - q[0]) * u, y, q[1] + (r[1] - q[1]) * u, [0, 1, 0], Object.assign({
        cls: G.LINE, lum: .62, acc: .85, kind: K.TRACE, layer, s, id, sz: .009,
        dx: (r[0] - q[0]) / l, dz: (r[1] - q[1]) / l }, o));
    }
  }
}
function padDisc(n, o) {
  const r = n.r, step = .011, k = Math.ceil(r / step);
  for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) {
    const x = i * step, z = j * step, d = Math.hypot(x, z) / r;
    if (d > 1) continue;
    add(n.x + x, n.y, n.z + z, [0, 1, 0], Object.assign({
      cls: d < .45 ? G.VIA : G.NODE, lum: d < .45 ? .28 : .9, acc: .55, kind: K.PAD, layer: n.layer, sz: step, id: n.id || 0 }, o));
  }
}

/* ======================================================================
   Board
   ====================================================================== */
function buildBoard() {
  const top = .03;
  const MASK = { cls: G.DOT, lum: .17, acc: .30 };
  const holes = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * (BW - .11), b * (BD - .11)]);
  /* solder mask + mounting holes */
  rect(0, top - .004, 0, BW, BD, .0285, [0, 1, 0], (x, z, u, v) => {
    for (const h of holes) { const d = Math.hypot(x - h[0], z - h[1]); if (d < .042) return null; if (d < .082) return { cls: G.NODE, lum: .82, layer: L.TOP }; }
    if (Math.abs(u) > .985 || Math.abs(v) > .98) return { cls: G.LINE, lum: .55, layer: L.TOP, dx: Math.abs(u) > .985 ? 0 : 1, dz: Math.abs(u) > .985 ? 1 : 0 };
    return Object.assign({ layer: L.TOP }, MASK);
  });
  walls(0, -.03, top, 0, BW, BD, .03, { cls: G.RAMP, lum: .42, acc: .2, layer: L.TOP });

  /* ---- components on the board ---- */
  const black = { cls: G.RAMP, lum: .36, layer: L.PARTS }, blackS = { cls: G.RAMP, lum: .24, layer: L.PARTS };
  const metal = { cls: G.RAMP, lum: .86, layer: L.PARTS }, metalS = { cls: G.RAMP, lum: .6, layer: L.PARTS };
  const legs = (cx, cz, hw, hd, n, sideAxis) => {
    for (let i = 0; i < n; i++) { const t = (i + .5) / n * 2 - 1;
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
        const out = .012 + k * .011, x = sideAxis ? cx + s * (hw + out) : cx + t * hw * .9, z = sideAxis ? cz + t * hd * .9 : cz + s * (hd + out);
        add(x, top + .022 - k * .005, z, [0, 1, 0], { cls: G.LINE, lum: .8, layer: L.PARTS, dx: sideAxis ? 1 : 0, dz: sideAxis ? 0 : 1, sz: .012 });
      } }
  };
  const ic = (cx, cz, hw, hd, h, n, mark) => {
    box(cx, top, cz, hw, h, hd, .0195, Object.assign({}, black, { fn: (u, v) => {
      if (Math.hypot(u + .78, v + .72) < .13) return { cls: G.NODE, lum: .9 };
      return mark ? mark(u, v) : null; } }), blackS);
    legs(cx, cz, hw, hd, n, true); legs(cx, cz, hw, hd, Math.max(3, Math.round(n * hw / hd * .8)), false);
  };
  const bars = (u, v) => (Math.abs(v) < .34 && Math.abs(u) < .62 && Math.abs(((v + .34) / .17 % 1) - .5) < .22 && u < .62 - ((v * 7 | 0) % 2 ? .3 : 0))
    ? { cls: G.BIT, lum: .72 } : null;
  ic(.86, -.36, .21, .145, .062, 9, bars);            /* memory */
  ic(.86, .06, .21, .145, .062, 9, bars);             /* memory */
  ic(-.90, .34, .17, .17, .06, 8, bars);              /* helper MCU */
  ic(-.36, .62, .13, .10, .055, 6, bars);             /* flash */
  ic(.40, .64, .11, .11, .05, 5, null);               /* power controller */
  box(.72, top, .60, .12, .085, .12, .019, Object.assign({}, metal, { cls: G.HASH, lum: .55 }), metalS);    /* inductor */
  box(-1.18, top, -.30, .17, .11, .15, .019, metal, metalS);                                               /* USB-C shell */
  box(-.55, top, -.66, .07, .05, .035, .016, metal, metalS);                                               /* crystal */
  for (const [x, z] of [[1.04, .62], [1.04, .40], [.96, .78]]) cylinder(x, top, z, .072, .15, .0185, metal);
  for (const [x, z, r] of [[-1.16, .05, 0], [-1.16, .16, 0], [-.62, .40, 1], [-.62, .48, 1], [.52, -.70, 0], [.62, -.70, 0], [.72, -.70, 0], [.22, .58, 1], [.22, .66, 1],
    [-.18, -.64, 0], [-.08, -.64, 0], [.02, -.64, 0], [.56, .30, 1], [.56, .22, 1], [-.64, .02, 1], [-.64, -.08, 1], [-.64, -.18, 1], [.12, .74, 0], [-.92, .68, 0], [-.80, .68, 0]]) {
    box(x, top, z, r ? .03 : .018, .022, r ? .018 : .03, .0135, { cls: G.RAMP, lum: .5, layer: L.PARTS }, { cls: G.RAMP, lum: .4, layer: L.PARTS });
    add(x + (r ? .036 : 0), top + .02, z + (r ? 0 : .036), [0, 1, 0], { cls: G.HASH, lum: .95, layer: L.PARTS, sz: .016 });
    add(x - (r ? .036 : 0), top + .02, z - (r ? 0 : .036), [0, 1, 0], { cls: G.HASH, lum: .95, layer: L.PARTS, sz: .016 });
  }
  /* pin header along the back edge */
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    const x = -.28 + i * .066, z = -.86 + j * .06;
    for (let k = 0; k < 7; k++) add(x, top + k * .016, z, [0, 1, 0], { cls: G.LINE, lum: .9, layer: L.PARTS, dx: 0, dz: 0, sz: .014, upright: 1 });
    rect(x, top + .004, z, .026, .026, .026, [0, 1, 0], () => ({ cls: G.RAMP, lum: .3, layer: L.PARTS }));
  }

  /* ---- top copper: buses from the main chip ---- */
  const c = .46;                                      /* chip keep-out half size */
  const bus = (n, from, to, bias) => { for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) * 2 - 1 : 0, f = from(t), g = to(t);
    const a = node(f[0], f[1], L.TOP, top, .016), b = node(g[0], g[1], L.TOP, top, .017);
    trace(a, b, L.TOP, top, bias ? bias(t) : .5); } };
  bus(7, t => [c, -.22 + t * .16], t => [.62, -.36 + t * .12], t => .5 - t * .3);
  bus(7, t => [c, .12 + t * .13], t => [.62, .06 + t * .12], t => .5);
  bus(6, t => [-c, .20 + t * .14], t => [-.71, .34 + t * .13], t => .5 + t * .3);
  bus(5, t => [-.28 + t * .13, c], t => [-.36 + t * .10, .51], t => .4);
  bus(5, t => [.26 + t * .12, c], t => [.38 + t * .08, .52], t => .5);
  bus(5, t => [-c, -.22 + t * .12], t => [-1.0, -.30 + t * .11], t => .6 - t * .25);
  bus(11, t => [t * .38, -c], t => [.21 + t * .48, -.79], t => .55 - Math.abs(t) * .35);
  for (const [a, b, q] of [[[.40, .76], [1.10, .76], .3], [[.60, .52], [.98, .50], .6], [[-.90, .53], [-.49, .62], .5], [[-.55, -.62], [-.30, -c], .5],
    [[-1.0, -.12], [-1.10, .34], .4], [[1.07, -.30], [1.24, .30], .2], [[1.07, .10], [1.22, -.62], .3], [[-.24, .74], [.06, .80], .5],
    [[-1.16, .46], [-1.22, .74], .5], [[-.70, -.48], [-1.20, -.62], .5], [[.90, -.60], [1.22, -.72], .5], [[-.90, -.70], [-.62, -.74], .4], [[.78, .34], [1.16, .20], .5], [[-.44, .80], [-1.04, .80], .5]])
    trace(node(a[0], a[1], L.TOP, top, .022, true), node(b[0], b[1], L.TOP, top, .022, true), L.TOP, top, q);

  /* ---- inner copper (signal) ---- */
  const yI = -.07;
  rect(0, yI - .004, 0, BW - .02, BD - .02, .036, [0, 1, 0], (x, z, u, v) => (Math.abs(u) > .985 || Math.abs(v) > .978)
    ? { cls: G.LINE, lum: .5, layer: L.INNER, dx: Math.abs(u) > .985 ? 0 : 1, dz: Math.abs(u) > .985 ? 1 : 0 } : { cls: G.DOT, lum: .11, acc: .2, layer: L.INNER });
  for (let i = 0; i < 15; i++) { const z = -.78 + i * .11, w = .35 + .65 * Math.abs(Math.sin(i * 2.1));
    trace(node(-1.2 * w, z, L.INNER, yI, .020), node(1.2 * (1.3 - w), z + (i % 2 ? .08 : -.08), L.INNER, yI, .020), L.INNER, yI, .2 + .6 * rnd()); }
  /* ---- ground plane: hatched copper ---- */
  const yG = -.13, hp = .105;
  rect(0, yG, 0, BW - .02, BD - .02, .021, [0, 1, 0], (x, z, u, v) => {
    if (Math.abs(u) > .985 || Math.abs(v) > .978) return { cls: G.HASH, lum: .55, layer: L.GROUND };
    const p = ((x + z) / hp % 1 + 1) % 1, q = ((x - z) / hp % 1 + 1) % 1;
    if (p < .2) return { cls: G.LINE, lum: .5, acc: .15, layer: L.GROUND, dx: .707, dz: -.707 };
    if (q < .2) return { cls: G.LINE, lum: .5, acc: .15, layer: L.GROUND, dx: .707, dz: .707 };
    return null;
  });

  /* ---- sensor + antenna module, hangs below ---- */
  const yS = -.24, sw = .82, sd = .60;
  rect(0, yS, 0, sw, sd, .023, [0, 1, 0], (x, z, u, v) => (Math.abs(u) > .975 || Math.abs(v) > .965)
    ? { cls: G.LINE, lum: .6, layer: L.SENSOR, dx: Math.abs(u) > .975 ? 0 : 1, dz: Math.abs(u) > .975 ? 1 : 0 } : { cls: G.DOT, lum: .18, acc: .3, layer: L.SENSOR });
  walls(0, yS - .04, yS, 0, sw, sd, .025, { cls: G.RAMP, lum: .4, acc: .15, layer: L.SENSOR });
  const SB = (cx, cz, hw, h, hd, o, s) => box(cx, yS, cz, hw, h, hd, .018, Object.assign({ layer: L.SENSOR }, o), Object.assign({ layer: L.SENSOR }, s));
  SB(-.42, .02, .20, .07, .20, { cls: G.RAMP, lum: .9, fn: (u, v) => Math.hypot(u, v) < .2 ? { cls: G.NODE, lum: .4 } : Math.hypot(u, v) < .62 && Math.hypot(u, v) > .5 ? { lum: .55 } : null }, { lum: .6 });  /* patch antenna */
  SB(.10, -.12, .10, .045, .10, { lum: .36, fn: (u, v) => Math.hypot(u + .7, v + .7) < .16 ? { cls: G.NODE, lum: .9 } : Math.abs(u) < .1 && Math.abs(v) < .55 || Math.abs(v) < .1 && Math.abs(u) < .55 ? { cls: G.BIT, lum: .8, acc: .6 } : null }, { lum: .25 }); /* IMU */
  SB(.12, .28, .07, .05, .07, { lum: .8, cls: G.RAMP }, { lum: .5 });                                                     /* barometer can */
  for (const [x, z] of [[.34, .02], [.34, .10], [-.10, .36], [-.02, .36], [-.10, -.40], [.30, -.38]]) SB(x, z, .022, .02, .03, { lum: .55 }, { lum: .4 });
  /* meander antenna */
  const ant = []; for (let i = 0; i <= 9; i++) { const x = .46 + i * .034; ant.push([x, i % 2 ? -.50 : -.10]); ant.push([x, i % 2 ? -.10 : -.50]); }
  const aid = traceId++; let al = 0; const aseg = ant.slice(1).map((p, i) => { const l = Math.hypot(p[0] - ant[i][0], p[1] - ant[i][1]), r = [ant[i], p, al, l]; al += l; return r; });
  for (const [p, q, l0, l] of aseg) { const n = Math.max(1, Math.ceil(l / .012)); for (let i = 0; i < n; i++) { const u = (i + .5) / n;
    add(p[0] + (q[0] - p[0]) * u, yS + .006, p[1] + (q[1] - p[1]) * u, [0, 1, 0], { cls: G.LINE, lum: .8, acc: .9, kind: K.TRACE, layer: L.SENSOR, s: (l0 + l * u) / al, id: aid, dx: (q[0] - p[0]) / l, dz: (q[1] - p[1]) / l, sz: .009 }); } }
  for (const [a, b] of [[[-.20, .02], [0, -.12]], [[.20, -.12], [.46, -.10]], [[.10, -.02], [.12, .21]], [[-.42, .24], [-.10, .48]], [[.19, .28], [.66, .40]], [[.0, -.2], [-.52, -.46]], [[.56, .10], [.20, -.06]]])
    trace(node(a[0], a[1], L.SENSOR, yS + .004, .018), node(b[0], b[1], L.SENSOR, yS + .004, .018), L.SENSOR, yS + .004, .5);

  for (const n of nodes) padDisc(n);

  /* ---- signal columns between layers (visible only when exploded) ---- */
  const col = (x, z, la, ya, lb, yb, id) => { const n = 46; for (let i = 0; i < n; i++) { const s = (i + .5) / n;
    add(x, ya, z, [0, 0, 0], { cls: G.LINE, lum: .5, acc: .9, kind: K.COLUMN, layer: la, layer2: lb, s, id, y2: yb, sz: .010, upright: 1 }); } };
  let cid = 500;
  for (const x of [-.34, -.12, .12, .34]) for (const z of [-.34, .34]) col(x, z, L.CHIP, .05, L.TOP, top, cid++);
  for (const [x, z] of [[.70, -.36], [1.02, -.36], [.70, .06], [1.02, .06], [-.90, .22], [-.90, .46], [.40, .64], [-.36, .62]]) col(x, z, L.PARTS, top, L.TOP, top, cid++);
  for (const [x, z] of [[-1.1, -.7], [1.1, -.7], [-1.1, .7], [1.1, .7], [-.5, -.2], [.55, .25], [0, .5]]) { col(x, z, L.TOP, -.03, L.INNER, yI, cid++); col(x * .92, z * .92, L.INNER, yI, L.GROUND, yG, cid++); }
  for (const [x, z] of [[-.7, -.5], [.7, -.5], [-.7, .5], [.7, .5], [-.2, .5], [.25, .5]]) col(x, z, L.GROUND, yG, L.SENSOR, yS, cid++);
}

/* ======================================================================
   Main chip: package, lid with the logo, activation plates inside
   ====================================================================== */
function logoMark(u, v) {            /* "/-\<" on the lid, v down the chip */
  const w = .15;
  if (Math.abs(v) > .34) return false;
  const t = (v + .34) / .68;                                   /* 0 top .. 1 bottom */
  if (Math.abs(u - (-.34 - .24 * t)) < w * .52) return true;   /* / */
  if (Math.abs(u - (-.34 + .24 * t)) < w * .52) return true;   /* \ */
  if (Math.abs(v - .10) < .075 && u > -.44 && u < -.24) return true;  /* - */
  return Math.abs(u - (.14 + .40 * Math.abs(t * 2 - 1))) < w * .6;    /* < */
}
function buildChip() {
  const top = .03, hp = .40;
  box(0, top, 0, hp, .05, hp, .0195, { cls: G.RAMP, lum: .30, layer: L.CHIP, kind: K.CHIP, fn: (u, v) =>
    (Math.max(Math.abs(u), Math.abs(v)) > .93) ? { cls: G.HASH, lum: .8 }
    : (Math.max(Math.abs(u), Math.abs(v)) > .84 && ((u * 20 | 0) + (v * 20 | 0)) % 2 === 0) ? { cls: G.NODE, lum: .75 } : null },
    { cls: G.RAMP, lum: .36, layer: L.CHIP, kind: K.CHIP });
  /* pins */
  for (const s of [-1, 1]) for (let i = 0; i < 15; i++) { const t = (i + .5) / 15 * 2 - 1;
    for (let k = 0; k < 4; k++) { const o = hp + .010 + k * .011;
      add(s * o, top + .02 - k * .004, t * hp * .93, [0, 1, 0], { cls: G.LINE, lum: .85, layer: L.CHIP, kind: K.CHIP, dx: 1, dz: 0, sz: .012 });
      add(t * hp * .93, top + .02 - k * .004, s * o, [0, 1, 0], { cls: G.LINE, lum: .85, layer: L.CHIP, kind: K.CHIP, dx: 0, dz: 1, sz: .012 }); } }
  /* lid = core -2: lifts away in the PLA scene */
  const lh = .29;
  box(0, top + .05, 0, lh, .045, lh, .0152, { cls: G.RAMP, lum: .60, layer: L.CHIP, kind: K.CHIP, core: CORES, fn: (u, v) =>
    Math.max(Math.abs(u), Math.abs(v)) > .91 ? { cls: G.HASH, lum: .95 } : logoMark(u, v) ? { cls: G.HASH, lum: 1, acc: 1 } : { lum: .22, cls: G.DOT } },
    { cls: G.RAMP, lum: .5, layer: L.CHIP, kind: K.CHIP, core: CORES });
  /* activation plates: 14 x 14 cells each */
  const n = 14, ph = .27;
  for (let c = 0; c < CORES; c++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = -ph + (i + .5) / n * ph * 2, z = -ph + (j + .5) / n * ph * 2;
    const edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
    for (let k = 0; k < 2; k++) for (let m = 0; m < 2; m++)
      add(x + (k - .5) * ph / n, top + .052, z + (m - .5) * ph / n, [0, 1, 0], { cls: G.CELL, lum: edge ? .95 : .42, layer: L.CHIP, kind: K.CHIP, core: c,
        s: c / (CORES - 1), id: (i * 31 + j * 17 + c * 7) % 251, sz: ph / n * .9, edge: edge ? 1 : 0 });
  }
  /* wires between the plates */
  for (let c = 0; c < CORES - 1; c++) for (let q = 0; q < 9; q++) {
    const x = (q % 3 - 1) * .17 + R(-.03, .03), z = ((q / 3 | 0) - 1) * .17 + R(-.03, .03);
    for (let i = 0; i < 12; i++) add(x, top + .052, z, [0, 0, 0], { cls: G.LINE, lum: .5, acc: 1, layer: L.CHIP, kind: K.CHIP, core: c + (i + .5) / 12, s: (c + (i + .5) / 12) / (CORES - 1), id: q * 5 + c, sz: .010, upright: 1, wire: 1 });
  }
}

/* ======================================================================
   Brain decode and matching
   ====================================================================== */
function decodeBrain() {
  const B = window.BRAIN, bin = atob(B.d), n = B.n, out = new Array(n);
  const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const dv = new DataView(u8.buffer);
  for (let i = 0; i < n; i++) {
    const o = i * 7, u = dv.getUint32(o, true);
    const x = B.lo[0] + (u & 1023) / 1023 * (B.hi[0] - B.lo[0]);
    const y = B.lo[1] + (u >>> 10 & 2047) / 2047 * (B.hi[1] - B.lo[1]);
    const z = B.lo[2] + (u >>> 21) / 2047 * (B.hi[2] - B.lo[2]);
    let ox = u8[o + 4] / 127.5 - 1, oy = u8[o + 5] / 127.5 - 1, oz = 1 - Math.abs(ox) - Math.abs(oy);
    if (oz < 0) { const t = ox; ox = (1 - Math.abs(oy)) * (t >= 0 ? 1 : -1); oy = (1 - Math.abs(t)) * (oy >= 0 ? 1 : -1); }
    const l = Math.hypot(ox, oy, oz) || 1;
    out[i] = { x, y: y + .12, z, nx: ox / l, ny: oy / l, nz: oz / l, f: u8[o + 6] / 127.5 - 1 };
  }
  return out;
}
/* order two clouds the same way: slices along a, then along b, so flights stay coherent */
function sliceSort(list, a, b, slices) {
  const s = list.slice().sort((p, q) => p[a] - q[a]), size = Math.ceil(s.length / slices), out = [];
  for (let i = 0; i < s.length; i += size) out.push(...s.slice(i, i + size).sort((p, q) => p[b] - q[b]));
  return out;
}

function build() {
  buildBoard(); buildChip();
  const brain = decodeBrain();
  const chip = pts.filter(p => p.kind === K.CHIP), body = pts.filter(p => p.kind !== K.CHIP);
  const pairs = [];
  for (const side of [-1, 1]) {
    const b = brain.filter(p => (p.x >= 0 ? 1 : -1) === side);
    const c = body.filter(p => (p.x >= 0 ? 1 : -1) === side);
    const n = Math.max(b.length, c.length);
    const bs = sliceSort(b, 'y', 'z', 24), cs = sliceSort(c, 'z', 'layer', 24);
    for (let i = 0; i < n; i++) {
      const bi = Math.floor(i * b.length / n), ci = Math.floor(i * c.length / n);
      const firstB = !i || Math.floor((i - 1) * b.length / n) !== bi, firstC = !i || Math.floor((i - 1) * c.length / n) !== ci;
      pairs.push([bs[bi], cs[ci], firstB ? 0 : 1, firstC ? 0 : 1]);
    }
  }
  /* random order: drawing a prefix on slow devices stays an even sample of both shapes */
  for (let i = pairs.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; const t = pairs[i]; pairs[i] = pairs[j]; pairs[j] = t; }
  const all = pairs.concat(chip.map(c => [null, c, 0, 0]));
  const N = all.length, F = n => new Float32Array(N * n);
  const A = { brain: F(4), bn: F(4), card: F(4), cn: F(4), mat: F(4), misc: F(4), ext: F(4) };
  all.forEach(([b, c, dupB, dupC], i) => {
    const r1 = rnd(), o = i * 4;
    if (b) { A.brain.set([b.x, b.y, b.z, b.f], o); A.bn.set([b.nx, b.ny, b.nz, dupB], o); }
    A.card.set([c.x, c.y, c.z, c.kind], o);
    A.cn.set([c.nx, c.ny, c.nz, c.sz], o);
    A.mat.set([c.cls, c.lum, c.acc, (c.upright ? 1 : 0) + (dupC ? 2 : 0)], o);
    A.misc.set([c.layer, c.layer2, c.s, c.id], o);
    /* ext: trace direction xz, core index, random */
    A.ext.set([c.dx, c.dz, c.kind === K.COLUMN ? c.y2 : c.core, r1], o);
  });
  return { N, body: pairs.length, attrs: A, board: { w: BW, d: BD }, cores: CORES };
}

window.Shapes = { build, G, K, L };
})();
