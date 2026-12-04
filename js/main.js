/* Scroll film, language, small interactions. */
(function () {
'use strict';
const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
const root = document.documentElement, body = document.body;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const seg = (v, a, b) => clamp((v - a) / (b - a));
const ss = (v, a, b) => smooth(seg(v, a, b));
const CHARS = '01<>/\\+=-{}#';
const EN = window.EN || {};

/* ======================================================================
   Language
   ====================================================================== */
const TR = {}, TR_ARIA = {};
$$('[data-i18n]').forEach(e => { TR[e.dataset.i18n] = e.innerHTML; });
$$('[data-i18n-aria]').forEach(e => { TR_ARIA[e.dataset.i18nAria] = e.getAttribute('aria-label'); });
const TR_TITLE = document.title, DESC = $('meta[name=description]'), TR_DESC = DESC.content;
let lang = 'tr';
const store = { get() { try { return localStorage.getItem('lang'); } catch (e) { return null; } }, set(v) { try { localStorage.setItem('lang', v); } catch (e) {} } };
function setLang(l, animate) {
  lang = l; root.lang = l;
  document.title = l === 'en' && EN.title || TR_TITLE; DESC.content = l === 'en' && EN.desc || TR_DESC;
  $$('[data-i18n]').forEach(e => {
    const k = e.dataset.i18n, html = l === 'en' ? (EN[k] !== undefined ? EN[k] : TR[k]) : TR[k];
    if (animate && !REDUCED.matches && /^(H1|H2|H3)$/.test(e.tagName)) scramble(e, html); else { e._scr = (e._scr || 0) + 1; delete e._to; e.removeAttribute('aria-label'); e.innerHTML = html; }
  });
  $$('[data-i18n-aria]').forEach(e => { const k = e.dataset.i18nAria; e.setAttribute('aria-label', l === 'en' && EN[k] || TR_ARIA[k]); });
  const b = $('#lang'); b.textContent = l === 'en' ? 'TR' : 'EN'; b.setAttribute('aria-label', l === 'en' ? 'TR, Türkçeye geç' : 'EN, switch to English'); b.lang = l === 'en' ? 'tr' : 'en';
}
/* headings decode from noise; assistive tech always gets the plain text */
function scramble(el, html) {
  const to = html !== undefined ? html : el._to !== undefined ? el._to : el.textContent, id = (el._scr = (el._scr || 0) + 1);
  if (/[<&]/.test(to)) { delete el._to; el.innerHTML = to; return; }
  el._to = to;                                  /* a second call must not read half-decoded noise */
  el.setAttribute('aria-label', to);
  const t0 = performance.now(), D = 620;
  (function tick(n) {
    if (el._scr !== id) return;
    const k = (n - t0) / D; let s = '';
    for (let i = 0; i < to.length; i++) { const a = i / to.length * .6;
      s += to[i] === ' ' ? ' ' : k > a + .4 ? to[i] : k > a - .15 ? CHARS[Math.random() * CHARS.length | 0] : ' '; }
    el.textContent = k < 1 ? s : to;
    if (k < 1) requestAnimationFrame(tick); else { delete el._to; el.removeAttribute('aria-label'); }
  })(t0);
}
$('#lang').addEventListener('click', () => { const l = lang === 'tr' ? 'en' : 'tr'; store.set(l); setLang(l, true); measureSoon(); });
const q = new URLSearchParams(location.search).get('lang'), saved = store.get();
const first = q === 'en' || q === 'tr' ? q : saved === 'en' || saved === 'tr' ? saved : /^tr\b/i.test(navigator.language || 'tr') ? 'tr' : 'en';
if (first !== 'tr' && window.EN) setLang(first);

if (!REDUCED.matches && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); if (e.target.getBoundingClientRect().top > innerHeight * .25) scramble(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
  $$('h2').forEach(h => io.observe(h));
}

/* ======================================================================
   Scroll cue: a trace with bits running down it
   ====================================================================== */
const wire = $('#wire'), WIRE = 4; let wireT = -1;
function drawWire(t) {
  const k = Math.floor(t * 7); if (k === wireT) return; wireT = k;
  let s = ''; for (let i = 0; i < WIRE; i++) { const d = ((k - i) % (WIRE + 3) + WIRE + 3) % (WIRE + 3); s += (d === 0 ? (k >> 3 & 1 ? '1' : '0') : d === 1 ? ((k >> 2) & 1 ? '0' : '1') : '|') + (i < WIRE - 1 ? '\n' : ''); }
  wire.textContent = s;
}
drawWire(0);

/* ======================================================================
   Scene
   ====================================================================== */
const canvas = $('#scene');
let scene = null, geo = null;
function fail() { root.classList.add('no-gl'); window.__booted = true; }
let dirty = true;
try {
  geo = window.Shapes.build();
  scene = window.AsciiScene.create(canvas, { geo, keep: /[?&]shot\b/.test(location.search), onRestore() { dirty = true; } });
} catch (e) { console.error(e); scene = null; }
if (!scene) { fail(); return; }

/* layer order: chip, parts, top copper, inner copper, ground, sensor */
const SCENES = {
  pla:        { zoom: 1.56, t: [0, .70, 0], ex: [.16, 0, 0, -.12, -.22, -.34], focus: [1, .14, .30, .06, .06, .06], core: 1, yaw: -.66, pitch: .42 },
  projects:   { zoom: 1.00, t: [0, .26, 0], ex: [1.28, .62, 0, -.36, -.62, -.86], focus: [.30, 1, .42, .12, .12, .12], core: 0, yaw: .62, pitch: .52 },
  background: { zoom: 1.00, t: [0, .20, 0], ex: [1.50, 1.16, .78, .06, -.60, -1.06], focus: [.14, .18, 1, 1, .85, .12], core: 0, yaw: -.60, pitch: .35 },
  learning:   { zoom: 1.14, t: [0, -.24, 0], ex: [.56, .46, .36, .28, .20, -1.00], focus: [.14, .18, .26, .14, .18, 1], core: 0, yaw: .58, pitch: .42 },
  contact:    { zoom: 1.00, t: [0, 0, 0], ex: [0, 0, 0, 0, 0, 0], focus: [1, 1, 1, 1, 1, 1], core: 0, yaw: -.42, pitch: .66 }
};
const REST = { ex: [0, 0, 0, 0, 0, 0], focus: [1, .9, .9, .9, .9, .9] };
const PITCH0 = .62;

const heroEl = $('.hero'), sceneEls = $$('[data-scene]'), gapEls = $$('.gap');
const NARROW = matchMedia('(max-width:819px),(max-width:1023px) and (orientation:portrait)');   /* keep in sync with style.css */
const cueEl = $('#cue'), claimEl = $('#claim'), signEl = $('.sign');
let heroEnd = 1, W = 1, H = 1, vh = 1, mob = false, HEAD = 60, STAGE = 0, M = null;
function top(e) { return e.getBoundingClientRect().top + window.scrollY; }
function measure() {
  W = document.documentElement.clientWidth; mob = NARROW.matches;
  vh = mob ? $('.hero-pin').offsetHeight : window.innerHeight;      /* svh on phones: the URL bar must not move the film */
  const ch = canvas.clientHeight || vh;
  const cs = getComputedStyle(document.querySelector('.stage-mask'));
  HEAD = $('.top').offsetHeight; STAGE = mob ? parseFloat(cs.height) || (HEAD + vh * .36) : 0;
  if (W !== scene.size.W || ch !== scene.size.H || scene.size.srcDpr !== (window.devicePixelRatio || 1)) scene.resize(W, ch, mob);
  H = ch; watchDpr();
  { const pin = $('.hero-pin').getBoundingClientRect().top;                 /* the brain ends above the cue, on phones above the name */
    heroEnd = (mob ? signEl : cueEl).getBoundingClientRect().top - pin - 12; }
  M = { heroTop: top(heroEl), heroH: heroEl.offsetHeight, sc: sceneEls.map(e => ({ id: e.dataset.scene, top: top(e), h: e.offsetHeight, right: e.classList.contains('left') })),
    gp: gapEls.map(e => ({ mid: top(e) + e.offsetHeight / 2, h: e.offsetHeight })) };
  dirty = true;
}
let dprQ = null;
function watchDpr() { const d = window.devicePixelRatio || 1; if (dprQ === d || !matchMedia) return; dprQ = d;
  const m = matchMedia('(resolution:' + d + 'dppx)'); if (m.addEventListener) m.addEventListener('change', measureSoon, { once: true }); }
let mt = 0; function measureSoon() { clearTimeout(mt); mt = setTimeout(measure, 60); }

/* column geometry */
let centreBottom = 0;                        /* free height above the contact text */
function colX(side) { return mob || side === 0 ? W / 2 : side > 0 ? W * .745 : W * .255; }
function cardY(side) { return mob ? HEAD + (STAGE - HEAD) * .5 : side === 0 ? HEAD + (centreBottom - HEAD) * .5 : HEAD + (H - HEAD) * .5; }
function cardS(side) {
  if (mob) return Math.min(W * .46 / 1.62, (STAGE - HEAD) / 2.95);
  if (side === 0) return Math.min(W * .40 / 1.62, (centreBottom - HEAD) / 2.5);
  return Math.min(W * .232 / 1.62, (H - HEAD) / 3.75);
}
const SIDE = { pla: 1, projects: -1, background: 1, learning: -1, contact: 0 };

const st = { x: 0, y: 0, S: 1, split: 0, card: 0, chip: 0, yawB: 0, pitchB: 0, yawC: 0, pitchC: 0, scaleB: 1, scaleC: 1, flat: 1, tx: 0, ty: 0, tz: 0,
  ex: new Float32Array(6), focus: new Float32Array(6), core: 0, power: 1, clipX: 0, clipW: 1e5, line: 0, lineL: 0, lineR: 0, lineY: 0, fade: 1 };
const mouse = { x: -1e4, y: -1e4, tx: 0, ty: 0, gx: 0, gy: 0 };

function opened(name, w, time) {             /* card in its column, opened by w */
  const c = SCENES[name], side = SIDE[name];
  st.x = colX(side); st.y = cardY(side); st.S = cardS(side) * mix(1, c.zoom, w);
  st.tx = c.t[0] * w; st.ty = c.t[1] * w; st.tz = c.t[2] * w;
  for (let i = 0; i < 6; i++) { st.ex[i] = c.ex[i] * w; st.focus[i] = mix(REST.focus[i], c.focus[i], w); }
  st.core = c.core * ss(w, .25, 1);
  st.yawC = c.yaw + Math.sin(time * .22) * .07; st.pitchC = mix(PITCH0, c.pitch, w);
  st.clipX = st.x; st.clipW = mob ? W : side === 0 ? W : W * .25;
  if (mob && name === 'background') st.S *= .84;
  if (mob && name === 'projects') st.S *= .94;
  if (mob && name === 'learning') st.S *= .86;
}

const IDLE0 = -1.15;
function idleYaw(t) { const a = t * .30 + IDLE0; return a - .30 * Math.sin(2 * a); }   /* lingers on the front and diagonal views */
let spin = 0;
function put(n, e, v) { v = v.toFixed(3); if (e['_' + n] !== v) { e['_' + n] = v; e.style.setProperty(n, v); } }

function compose(y, rawY, time, red) {
  st.split = 1; st.card = 1; st.chip = 1; st.flat = 1; st.line = 0; st.power = 1; st.fade = 1; st.scaleB = 1; st.scaleC = 1; st.yawB = 0; st.pitchB = .12;
  const o = clamp((y - M.heroTop) / (M.heroH - vh));
  centreBottom = Math.max(HEAD + 120, vh * .52 + Math.min(0, M.sc[M.sc.length - 1].top - rawY));
  put('--cue', cueEl, 1 - seg(o, .0, .04));
  put('--claim', claimEl, (red ? ss(o, .5, .8) : ss(o, .77, .85)) * (mob ? 1 - ss(o, .94, 1) : 1 - ss(o, .90, .98)));
  put('--sign', signEl, 1 - ss(o, .95, 1));
  const clip = mob ? 'inset(0 0 ' + Math.max(0, mix(0, H - STAGE, ss(o, .81, .97))).toFixed(1) + 'px 0)' : '';
  if (canvas._clip !== clip) canvas.style.clipPath = canvas._clip = clip;
  body.classList.toggle('stage-on', mob && o > .97);
  root.classList.toggle('scrolled', rawY > vh * .5 && o > .98);

  if (o < 1) {
    /* ------ opening film ------ */
    const p = red ? (o < .5 ? 0 : 1) : o;
    /* at every angle the brain spans .91 above and 1.06 below its centre */
    const sHero = Math.min((vh - HEAD) * (mob ? .66 : .90) / 1.95, W * (mob ? 1.14 : .62) / 2.05, (heroEnd - HEAD - 4) / 1.97);
    const front = ss(p, .02, .17);
    let yaw = idleYaw(red ? 0 : time) + spin; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    st.yawB = yaw * (1 - front) + Math.sin(time * .5) * .06 * front; st.pitchB = mix(.20, .10, front);
    st.split = ss(p, .14, .40); st.chip = ss(p, .20, .44); st.card = seg(p, .38, .82);
    const tl = ss(p, .60, .84), mv = ss(p, .85, 1);
    const yaw1 = SCENES.pla.yaw + (red ? 0 : Math.sin(time * .22) * .07);
    st.yawC = mix(0, yaw1, tl); st.pitchC = mix(Math.PI / 2, PITCH0, tl);
    for (let i = 0; i < 6; i++) { st.ex[i] = 0; st.focus[i] = mix(1, REST.focus[i], mv); }
    st.tx = st.ty = 0; st.tz = .22 * (1 - tl); st.core = 0;
    const sBoard = mob ? W * .46 / 1.62 : Math.min(W * .34 / 1.62, (H - HEAD) * .60 / 2.0);
    const s1 = mix(sHero * (mob ? mix(1, .80, st.split) : 1), sBoard, ss(p, .44, .78)), s2 = mix(s1, cardS(1), mv);
    st.S = s2; st.scaleC = mix(.82, 1, ss(p, .44, .78));
    const yBrain = Math.max(HEAD + 4 + .91 * sHero, Math.min(mob ? vh * .45 : HEAD + (vh - HEAD) * .425, heroEnd - 1.06 * sHero));
    const yBoard = (mob ? vh * .45 : HEAD + (vh - HEAD) * .425) - vh * (mob ? 0 : .02), yHero = mix(yBrain, yBoard, ss(p, .46, .78));
    st.x = mix(W / 2, mob ? W / 2 : colX(1), mv); st.y = mix(yHero, cardY(1), mv);
    st.power = mix(.75, 1, ss(p, .74, .86));
    st.clipX = st.x; st.clipW = mix(W * 1.2, mob ? W : W * .25, ss(mv, .6, 1));
    return;
  }

  /* ------ which gap are we in? ------
     t runs 0..1 over a long stretch of scroll: layers close, the card tilts edge-on,
     becomes a rule, crosses, and everything happens again in reverse on the other side.
     Every channel moves in one direction per half, so nothing swings back. */
  const G = M.gp; let gi = -1, t = 0;
  for (let i = 0; i < G.length; i++) { const tt = gapT(G[i], y); if (tt > 0) { gi = i; t = tt; } }
  const idx = gi >= 0 ? (t < MID ? gi : gi + 1) : 0;
  const sc = M.sc[idx], name = sc.id, c = SCENES[name];
  let w;
  if (red) w = 1;
  else if (gi === idx) w = 1 - s5(seg(t, 0, .36));                      /* leaving */
  else if (gi === idx - 1 && gi >= 0) w = s5(seg(t, .64, 1));           /* arriving */
  else w = s5(seg((sc.top - y) / vh, .85, .08));                        /* first scene, after the opening */
  if (idx === 0 && gi === 0 && !red) w = Math.min(w, s5(seg((sc.top - y) / vh, .85, .08)));
  opened(name, w, red ? 0 : time);
  if (name === 'contact') { st.power = 1 + .7 * w; st.yawC += Math.sin(time * .3) * .10 * (red ? 0 : w); }
  if (gi < 0 || red || t <= 0 || t >= 1) return;

  const sf = SIDE[M.sc[gi].id], so = SIDE[M.sc[gi + 1].id];
  const edge = t < MID ? ss(t, .10, .47) : 1 - ss(t, .56, .93);
  st.pitchC = c.pitch * (1 - edge); st.yawC *= 1 - edge; st.flat = 1 - .94 * ss(edge, .60, 1);
  st.line = t < MID ? ss(t, .39, .485) : 1 - ss(t, .545, .64);
  const half = 1.36 * cardS(sf), half2 = 1.36 * cardS(so), xf = colX(sf), xt = colX(so);
  const stretch = ss(t, .41, .53), gather = ss(t, .50, .62);
  const full = [mob ? 0 : W * .04, mob ? W : W * .96];
  st.lineL = mix(mix(xf - half, full[0], stretch), xt - half2, gather);
  st.lineR = mix(mix(xf + half, full[1], stretch), xt + half2, gather);
  /* the rule drifts with the page but stays inside the empty band between the two texts */
  st.lineY = mob ? STAGE - 16 : vh * .5 + (G[gi].mid - y - vh * .5) * .16;
  st.y = mix(st.y, mob ? STAGE - 30 : st.lineY, t < MID ? ss(t, .12, .46) : 1 - ss(t, .57, .90));
  st.clipW = mix(st.clipW, W, t < MID ? ss(t, .34, .42) : 1 - ss(t, .61, .69));
}
const MID = .515;                                   /* side switch, hidden while the card is a rule */
const s5 = v => { v = clamp(v); return v * v * v * (v * (v * 6 - 15) + 10); };
function gapT(g, y) { const v = (g.mid - y) / vh; return mob ? seg(v, 1.05, .10) : seg(v, 1.33, -.32); }

/* ---------- loop ---------- */
let sy = window.scrollY, last = 0, t0 = 0, slow = 0, frames = 0, raised = false, paused = false, vel = 0, veil = 1, glideStop = null;
const shot = new URLSearchParams(location.search).has('shot');
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || !M) return;
  const red = REDUCED.matches, dt = Math.min(.1, (now - last) / 1000 || .016); last = now;
  const raw = window.scrollY;
  if (red) { if (!dirty && raw === sy) return; sy = raw; }
  else {
    const d = raw - sy, end = M.heroTop + M.heroH - vh, prev = sy;
    if (raw < end || sy < end) {                     /* opening: plain easing */
      sy += d * (1 - Math.pow(Math.abs(d) > vh * 2.5 ? .00001 : .0012, dt));
      vel = dt > 0 ? (sy - prev) / dt : 0;
    } else {                                         /* sections: critically damped spring, wheel steps melt together */
      const n = Math.max(1, Math.ceil(dt / .008)), h = dt / n;
      for (let i = 0; i < n; i++) { const e = raw - sy, o = 5.6 + 8.5 * clamp(Math.abs(e) / vh / .45); vel += (e * o * o - 2 * o * vel) * h; sy += vel * h; }
    }
    if (glideStop) { sy = raw; vel = 0; }             /* a scripted glide is already smooth: follow it exactly, so card and text never part */
    if (raw > end) { const lim = clamp(sy, raw - vh * .6, raw + vh * .6); if (lim !== sy) { sy = lim; vel = 0; } }
    if (Math.abs(raw - sy) < .4 && Math.abs(vel) < 6) { sy = raw; vel = 0; }
    if (!paused) spin += clamp(Math.abs(d) / vh, 0, 1) * dt * 2.2;
  }
  dirty = false;
  const time = red ? 4 : (paused ? t0 : (t0 += dt));
  mouse.tx += (mouse.gx - mouse.tx) * Math.min(1, dt * 5); mouse.ty += (mouse.gy - mouse.ty) * Math.min(1, dt * 5);
  compose(sy, raw, time, red);
  if (!red && raw > M.heroTop + M.heroH - vh) {
    /* only a real jump (page down, anchor) inside a transition can meet text; then the card dissolves once */
    const busy = !mob && M.gp.some(g => { const a = gapT(g, sy), b = gapT(g, raw); return Math.abs(a - b) > .32; });
    veil += ((busy ? 0 : 1) - veil) * (1 - Math.exp(-dt * (busy ? 60 : 4)));
    st.fade = busy ? 0 : veil;
  } else veil = 1;
  scene.render(st, time, mouse);
  if (!red && raw < vh) drawWire(time);
  /* quality governor: after warm-up, step down if frames are consistently slow */
  if (!red && ++frames > 40 && !shot) {
    /* 33 ms is a 30 fps cap and 100 ms is a stall; neither is a slow GPU */
    slow = slow * .985 + (dt > .040 && dt < .099 ? .015 : 0);
    if (slow > .6 && scene.size.quality > .5) { scene.setQuality(scene.size.quality > .8 ? .65 : .45); slow = 0; frames = 0; }
    else if (slow < .02 && frames > 900 && !raised && scene.size.quality < 1) { raised = true; frames = 0; scene.setQuality(1); }
  }
}
addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; mouse.x = e.clientX; mouse.y = e.clientY; mouse.gx = (e.clientX / W - .5) * .22; mouse.gy = (e.clientY / vh - .5) * .14; }, { passive: true });
document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -1e4; mouse.gx = mouse.gy = 0; });
addEventListener('resize', measureSoon);
/* the menu marks where you are: PLA and other projects count as Projects */
const navLinks = { projects: $('nav a[href="#projects"]'), contact: $('nav a[href="#contact"]') };
let navOn = null;
function markNav() {
  if (!M) return;
  const y = window.scrollY + vh * .45, at = id => M.sc.find(s => s.id === id);
  const p0 = at('pla'), l0 = at('learning'), c0 = at('contact');
  const on = c0 && y >= c0.top - vh * .1 ? 'contact' : p0 && l0 && y >= p0.top && y < l0.top ? 'projects' : null;
  if (on === navOn) return; navOn = on;
  for (const k in navLinks) if (navLinks[k]) { if (k === on) navLinks[k].setAttribute('aria-current', 'location'); else navLinks[k].removeAttribute('aria-current'); }
}
addEventListener('scroll', markNav, { passive: true });
const motion = $('#motion');
motion.addEventListener('click', () => { paused = !paused; motion.setAttribute('aria-pressed', String(paused)); motion.firstElementChild.textContent = paused ? '|>' : '||'; });
/* scripted scrolls: the page glides instead of jumping, and any input hands control back */
function glide(to, D, curve) {
  if (glideStop) glideStop();
  const from = window.scrollY, t1 = performance.now(), evs = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  let live = true; const stop = glideStop = () => { live = false; if (glideStop === stop) glideStop = null; evs.forEach(n => removeEventListener(n, stop)); };
  setTimeout(() => live && evs.forEach(n => addEventListener(n, stop, { passive: true })), 60);
  (function go(n) { if (!live) return; const k = clamp((n - t1) / D); window.scrollTo(0, mix(from, to, curve(k))); if (k < 1) requestAnimationFrame(go); else stop(); })(t1);
}
/* where the browser would land for an anchor, scroll-padding and scroll-margin included; no paint happens in between */
function anchorY(id) {
  const el = id && document.getElementById(id); if (!el) return 0;
  const y0 = window.scrollY; el.scrollIntoView(); const y = window.scrollY; window.scrollTo(0, y0); return y;
}
/* the cue plays the opening instead of jumping over it */
cueEl.addEventListener('click', e => {
  if (REDUCED.matches || e.detail === 0) return;            /* keyboard: plain anchor */
  e.preventDefault();
  const D = 6400 * (1 - clamp((window.scrollY - M.heroTop) / M.heroH)) + 300;
  glide(M.heroTop + M.heroH, D, k => k * k * (3 - 2 * k) * .4 + k * .6);
});
/* menu and logo: a short glide, longer for longer trips but never slow */
for (const a of document.querySelectorAll('.top a[href^="#"]')) a.addEventListener('click', e => {
  if (REDUCED.matches || e.detail === 0 || !M) return;     /* keyboard and reduced motion: plain anchor */
  e.preventDefault();
  const to = anchorY(a.hash.slice(1)), dist = Math.abs(to - window.scrollY) / vh;
  if (dist < .02) return;
  if (location.hash !== a.hash) history.pushState(null, '', a.hash);
  glide(to, Math.min(1900, 380 + 420 * Math.sqrt(dist)), k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
});
new ResizeObserver(measureSoon).observe($('#main'));
REDUCED.addEventListener && REDUCED.addEventListener('change', () => { dirty = true; measureSoon(); });
measure();
if (document.fonts && document.fonts.load) document.fonts.load('700 16px "JetBrains Mono"').then(() => { scene.refreshAtlas(); measure(); }).catch(() => {});
window.__film = { st, get M() { return M; }, get size() { return scene.size; }, set time(v) { t0 = v; } };
window.__booted = true; root.classList.remove('no-gl');
measure();
markNav();
requestAnimationFrame(frame);
})();
