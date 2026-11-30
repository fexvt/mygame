// PROTOTYPE - NOT FOR PRODUCTION
// Vacuum Run: the all-player minigame of Dust Bunnies.
// Implements brief.md (core loop: "Everyone plays a minigame and earns Couch Change by place; the
// winner rolls first next round") to the contract in ARCHITECTURE.md, section "VacuumRun".
//
// Every bunny plays at once on a rug. Grab fluff, dodge the Vacuum, dash out of its suction.
// Places: survivors by fluff collected (ties: seat order), then the sucked-up, latest out first.
//
// Uses the shared globals from index.html: tune, rng, W, H, FONT, panel, pressed, down, tone,
// events. Drives Art (art.js) every step. Never touches Couch Change or match.order.
// All randomness is rng(); all timing is accumulated dt.
(function () {
'use strict';

// ============================================================================================
// TUNING KNOBS WITHOUT A CONFIG KEY (yet). Each is read through knob(name): once the integrator
// adds the same name to config.js, the live tune.<name> wins and this default is ignored.
// value, min, max, step, unit: ready to paste into config.js.
// ============================================================================================
const KNOBS = {
  mgIntroTime:      { value: 2.5,  min: 1,    max: 6,   step: 0.1,  unit: 's' },     // intro card before the countdown
  mgCountStep:      { value: 0.7,  min: 0.3,  max: 1.2, step: 0.05, unit: 's' },     // each of 3, 2, 1
  mgEndHold:        { value: 1.0,  min: 0.2,  max: 3,   step: 0.1,  unit: 's' },     // "Time!" hold before results
  mgResultsTime:    { value: 3.0,  min: 1,    max: 8,   step: 0.5,  unit: 's' },     // results card (act skips after 1 s)
  mgAccelTime:      { value: 0.06, min: 0.01, max: 0.4, step: 0.01, unit: 's' },     // movement response time constant
  mgDashBuffer:     { value: 0.12, min: 0,    max: 0.3, step: 0.01, unit: 's' },     // early dash press still fires
  mgBunnyRadius:    { value: 0.55, min: 0.3,  max: 1,   step: 0.05, unit: 'units' }, // body radius at scale 1
  mgBunnyPush:      { value: 25,   min: 2,    max: 60,  step: 1,    unit: '1/s' },   // how fast overlapping bunnies separate
  mgVacNozzle:      { value: 1.4,  min: 0,    max: 3,   step: 0.05, unit: 'units' }, // nozzle ahead of the Vacuum's centre
  mgVacBodyRadius:  { value: 1.3,  min: 0.5,  max: 3,   step: 0.05, unit: 'units' }, // solid body (sides and back are safe)
  mgVacTurnRate:    { value: 1.6,  min: 0.3,  max: 6,   step: 0.1,  unit: 'rad/s' }, // limited turning: side-steps work
  mgVacRetarget:    { value: 2.0,  min: 0.5,  max: 6,   step: 0.1,  unit: 's' },     // re-picks its prey this often (+-20%)
  mgVacFluffWeight: { value: 1.0,  min: 0,    max: 5,   step: 0.1,  unit: 'units/fluff' }, // each fluff counts as this much closer
  mgVacSweepAngle:  { value: 0.45, min: 0,    max: 1.2, step: 0.05, unit: 'rad' },   // zig-zag amplitude off the prey line
  mgVacSweepRate:   { value: 2.4,  min: 0,    max: 8,   step: 0.1,  unit: 'rad/s' }, // zig-zag phase speed
  mgSuckTime:       { value: 0.45, min: 0.1,  max: 1.5, step: 0.05, unit: 's' },     // spin-shrink into the nozzle
  mgCatchFreeze:    { value: 0.1,  min: 0,    max: 0.3, step: 0.01, unit: 's' },     // hit-stop on a catch
  mgSuckShake:      { value: 0.35, min: 0,    max: 2,   step: 0.05, unit: 'trauma/s' }, // camera rumble at full roar
  mgFluffRadius:    { value: 0.35, min: 0.1,  max: 1,   step: 0.05, unit: 'units' }, // pickup reach of a fluff bit
  mgFluffClear:     { value: 5,    min: 1,    max: 12,  step: 0.5,  unit: 'units' }, // fluff spawns at least this far from the nozzle
  mgCamZoom:        { value: 1.25, min: 0.8,  max: 2,   step: 0.05, unit: 'x' },     // camera framing the whole rug
  mgMsgTime:        { value: 1.8,  min: 0.5,  max: 4,   step: 0.1,  unit: 's' },     // "<name> got sucked up!" hold
  mgBotReactSlow:   { value: 0.5,  min: 0.1,  max: 1.5, step: 0.05, unit: 's' },     // bot decision interval at skill 0
  mgBotReactFast:   { value: 0.12, min: 0.05, max: 0.8, step: 0.01, unit: 's' },     // bot decision interval at skill 1
  mgBotDangerLo:    { value: 1.0,  min: 0.5,  max: 3,   step: 0.05, unit: 'x mgSuckRadius' }, // flee radius at skill 0
  mgBotDangerHi:    { value: 1.7,  min: 0.5,  max: 3,   step: 0.05, unit: 'x mgSuckRadius' }, // flee radius at skill 1
  mgBotDashLo:      { value: 0.15, min: 0,    max: 1,   step: 0.05, unit: 'chance' }, // escape-dash chance per decision, skill 0
  mgBotDashHi:      { value: 0.8,  min: 0,    max: 1,   step: 0.05, unit: 'chance' }, // escape-dash chance per decision, skill 1
  mgBotSpeedLo:     { value: 0.85, min: 0.5,  max: 1,   step: 0.01, unit: 'x mgBunnySpeed' }, // bot speed at skill 0 (1.0 at skill 1)
  mgBotSteerSlow:   { value: 0.3,  min: 0.02, max: 1,   step: 0.01, unit: 's' },     // steering smoothing at skill 0
  mgBotSteerFast:   { value: 0.08, min: 0.02, max: 1,   step: 0.01, unit: 's' },     // steering smoothing at skill 1
  mgBotJitter:      { value: 0.6,  min: 0,    max: 1.5, step: 0.05, unit: 'rad' },   // aim wobble at skill 0 (none at 1)
};
/** Live value of a minigame knob: tune.<name> once config.js has it, else the default above. */
function knob(name) {
  const c = window.CONFIG && window.CONFIG[name];
  return c && typeof c.value === 'number' ? tune[name] : KNOBS[name].value;
}

// Presentation constants (feel of the animation, not balance).
const FACE_RATE = 14;          // rad/s a bunny turns to face its motion
const SQUASH_K = 320;          // squash spring stiffness
const SQUASH_C = 15;           // squash spring damping (underdamped: overshoots, settles)
const GO_SHOW = 0.7;           // s "GO!" stays up
const INTRO_MIN_SKIP = 0.4;    // s before the intro can be skipped
const RESULTS_MIN_SKIP = 1.0;  // s before the results can be skipped (spec: after 1 s)
const VAC_SCALE = 1;           // Vacuum figure scale
const MAX_MSGS = 3;

// ============================================================================================
// Phase state machine: explicit transition table. go() refuses anything not listed.
// ============================================================================================
const TRANSITIONS = {
  intro:    ['count'],
  count:    ['play'],
  play:     ['end'],
  end:      ['results'],
  results:  ['finished'],
  finished: [],
};

let S = null; // the running minigame, built by start()

// ---- small math ----------------------------------------------------------------------------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
function turnToward(a, target, maxStep) {
  const d = wrap(target - a);
  return Math.abs(d) <= maxStep ? wrap(target) : wrap(a + Math.sign(d) * maxStep);
}
function rotate(x, z, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return { x: x * c + z * s, z: -x * s + z * c };
}

// ---- queries -------------------------------------------------------------------------------
const active = b => !b.caught;                          // still on the rug and catchable
const baseScale = b => 1 + tune.growPerShiny * (b.p.shinys || 0);
const radius = b => knob('mgBunnyRadius') * baseScale(b);
function nozzle() {
  const v = S.vac, o = knob('mgVacNozzle');
  return { x: v.x + Math.sin(v.face) * o, z: v.z + Math.cos(v.face) * o };
}
function anyActPressed() {
  return S.b.some(b => b.human && b.keys.act && pressed(b.keys.act));
}

// ---- sound: a tiny game-time queue so sequences need no timers -------------------------------
function sfx(seq) { for (const s of seq) S.sfx.push({ t: s[0], f: s[1], d: s[2], type: s[3], v: s[4] }); }
function runSfx(dt) {
  for (let i = S.sfx.length - 1; i >= 0; i--) {
    const s = S.sfx[i];
    s.t -= dt;
    if (s.t <= 0) { tone(s.f, s.d, s.type, s.v); S.sfx.splice(i, 1); }
  }
}
function say(msg, color) {
  S.msgs.push({ text: msg, color, t: knob('mgMsgTime') });
  while (S.msgs.length > MAX_MSGS) S.msgs.shift();
}

// ============================================================================================
// Start
// ============================================================================================
function start(match) {
  const players = match.players;
  const w = tune.mgArenaW, d = tune.mgArenaD;
  S = {
    match, w, d,
    phase: 'intro', phaseT: 0, t: 0, playT: 0, freeze: 0,
    countShown: -1, lastTick: -1, roarT: 0, endWhy: '',
    fluff: [], nextFluff: 1, msgs: [], sfx: [],
    b: [], vac: null,
  };
  VacuumRun.done = false;
  VacuumRun.places = [];

  const n = players.length;
  S.b = players.map((p, seat) => ({
    p, id: p.id, seat, name: p.name, color: p.color,
    human: !!(p.human && p.keys), keys: p.keys,
    x: (-0.35 + 0.7 * (seat + 0.5) / n) * w, z: d / 2 - 1.6,
    vx: 0, vz: 0, face: 0, y: 0, walk: seat * 1.3,
    sq: 0, sqV: 0, spin: 0, shrink: 1,
    dashT: 0, dashCd: 0, dashBuf: 0, dx: 0, dz: 1, pullFrac: 0,
    fluff: 0, caught: false, out: false, outAt: 0, suckT: 0,
    ai: { think: 0, mode: 'seek', dir: { x: 0, z: 0 }, want: null, fluffId: -1,
          flee: { x: 0, z: 1 }, jit: 0, dash: false },
  }));
  const bodyR = knob('mgVacBodyRadius');
  S.vac = { x: 0, z: -d / 2 + bodyR + 0.5, face: 0, act: 0.1, speed: tune.mgVacSpeed,
            target: -1, retarget: 0, sweep: rng() * Math.PI * 2 };
  for (const b of S.b) {
    b.ai.think = rng() * lerp(knob('mgBotReactSlow'), knob('mgBotReactFast'), clamp(tune.botSkill, 0, 1));
  }
  topUpFluff();

  Art.setMode('arena');
  Art.arena({ w, d });
  Art.camera({ x: 0, z: 0, zoom: knob('mgCamZoom') });
  Art.hazard('dog', { visible: false });
  Art.hazard('cat', { visible: false });
  pose();
}

// ============================================================================================
// Update: one fixed step
// ============================================================================================
function update(dt) {
  if (!S || S.phase === 'finished') return;
  S.t += dt;
  S.phaseT += dt;
  runSfx(dt);
  for (let i = S.msgs.length - 1; i >= 0; i--) if ((S.msgs[i].t -= dt) <= 0) S.msgs.splice(i, 1);

  switch (S.phase) {
    case 'intro':
      if (S.phaseT >= knob('mgIntroTime') || (S.phaseT > INTRO_MIN_SKIP && anyActPressed())) go('count');
      break;
    case 'count': {
      const step = knob('mgCountStep');
      const idx = Math.floor(S.phaseT / step);
      if (idx < 3 && idx !== S.countShown) { S.countShown = idx; tone(523, 0.14, 'square', 0.22); }
      if (S.phaseT >= 3 * step) go('play');
      break;
    }
    case 'play':
      play(dt);
      break;
    case 'end':
      animateSucking(dt);
      if (S.phaseT >= knob('mgEndHold') && !S.b.some(b => b.caught && !b.out)) go('results');
      break;
    case 'results':
      if (S.phaseT >= knob('mgResultsTime') || (S.phaseT > RESULTS_MIN_SKIP && anyActPressed())) go('finished');
      break;
  }
  if (S.phase === 'finished') return;
  animateVisuals(dt);
  pose();
}

function go(to) {
  if (!TRANSITIONS[S.phase].includes(to)) {
    console.warn(`VacuumRun: no transition ${S.phase} -> ${to}`);
    return;
  }
  S.phase = to;
  S.phaseT = 0;
  if (to === 'count') {
    S.countShown = -1;
  } else if (to === 'play') {
    S.playT = 0;
    tone(1046, 0.3, 'square', 0.25);
    pickTarget();
  } else if (to === 'end') {
    for (const b of S.b) { b.vx = 0; b.vz = 0; b.dashT = 0; }
    if (S.endWhy === 'time') { say('Time!', '#ffffff'); sfx([[0, 784, 0.12, 'square', 0.22], [0.12, 1046, 0.25, 'square', 0.22]]); }
    else say('The Vacuum got everyone!', '#ffffff');
  } else if (to === 'results') {
    const places = computePlaces();
    VacuumRun.places = places;
    events.push({ type: 'minigame', places: places.slice() });
    const win = S.b.find(b => b.id === places[0]);
    if (win && !win.out) Art.camera({ x: win.x, z: win.z, zoom: 2.2 });
    else Art.camera({ x: 0, z: 0, zoom: knob('mgCamZoom') });
    sfx([[0, 523, 0.12, 'square', 0.2], [0.12, 659, 0.12, 'square', 0.2],
         [0.24, 784, 0.12, 'square', 0.2], [0.36, 1046, 0.3, 'square', 0.22]]);
  } else if (to === 'finished') {
    // Hand the figures back clean: the board poses x/z/face itself, but would inherit these.
    for (const b of S.b) {
      Art.bunny(b.id, { visible: true, out: false, spin: 0, squash: 0, y: 0, scale: baseScale(b), turn: false });
    }
    Art.fluff([]);
    Art.hazard('vacuum', { visible: false, act: 0 });
    VacuumRun.done = true;
  }
}

/**
 * Places, 1st first: survivors by fluff (ties: seat order), then the sucked-up, the later they
 * went out the better (ties: more fluff, then seat order).
 */
function computePlaces() {
  const surv = S.b.filter(b => !b.caught).sort((a, c) => c.fluff - a.fluff || a.seat - c.seat);
  const outs = S.b.filter(b => b.caught).sort((a, c) => c.outAt - a.outAt || c.fluff - a.fluff || a.seat - c.seat);
  return surv.concat(outs).map(b => b.id);
}

// ============================================================================================
// Play
// ============================================================================================
function play(dt) {
  // Dash presses are read even during hit-stop, and buffered until they can fire.
  for (const b of S.b) if (b.human && active(b) && pressed(b.keys.act)) b.dashBuf = knob('mgDashBuffer');

  if (S.freeze > 0) { S.freeze -= dt; return; } // hit-stop: the frozen pose holds
  S.playT += dt;

  const remain = tune.mgDuration - S.playT;
  const sec = Math.ceil(remain);
  if (sec <= 5 && sec >= 1 && sec !== S.lastTick) { S.lastTick = sec; tone(880, 0.07, 'square', 0.15); }

  for (const b of S.b) {
    if (!active(b)) continue;
    moveBunny(b, b.human ? humanIntent(b) : botIntent(b, dt), dt);
  }
  separate(dt);
  updateVacuum(dt);
  animateSucking(dt);
  catches();
  collectFluff();
  topUpFluff();
  roar(dt);

  if (S.playT >= tune.mgDuration) { S.endWhy = 'time'; go('end'); }
  else if (!S.b.some(active) && !S.b.some(b => b.caught && !b.out)) { S.endWhy = 'all'; go('end'); }
}

function humanIntent(b) {
  const k = b.keys;
  let mx = (down.has(k.right) ? 1 : 0) - (down.has(k.left) ? 1 : 0);
  let mz = (down.has(k.down) ? 1 : 0) - (down.has(k.up) ? 1 : 0); // up = away from the camera (-z)
  const len = Math.hypot(mx, mz);
  if (len > 0) { mx /= len; mz /= len; } // diagonals are not faster
  return { mx, mz, dash: b.dashBuf > 0 };
}

function moveBunny(b, it, dt) {
  const skill = clamp(tune.botSkill, 0, 1);
  const spd = tune.mgBunnySpeed * (b.human ? 1 : lerp(knob('mgBotSpeedLo'), 1, skill));
  b.dashCd = Math.max(0, b.dashCd - dt);
  b.dashBuf = Math.max(0, b.dashBuf - dt);

  if (it.dash && b.dashCd <= 0 && b.dashT <= 0) startDash(b, it);

  if (b.dashT > 0) {
    b.dashT = Math.max(0, b.dashT - dt);
    b.vx = b.dx * tune.mgDashSpeed;
    b.vz = b.dz * tune.mgDashSpeed;
  } else {
    const a = 1 - Math.exp(-dt / Math.max(0.001, knob('mgAccelTime')));
    b.vx += (it.mx * spd - b.vx) * a;
    b.vz += (it.mz * spd - b.vz) * a;
  }

  // Suction: pulls toward the nozzle, stronger closer. A dash ignores it (breaks free).
  const pull = suction(b);
  b.pullFrac = pull.frac;
  const px = b.dashT > 0 ? 0 : pull.x, pz = b.dashT > 0 ? 0 : pull.z;
  b.x += (b.vx + px) * dt;
  b.z += (b.vz + pz) * dt;
  clampToRug(b);

  const sp = Math.hypot(b.vx, b.vz);
  if (sp > 0.6) b.face = turnToward(b.face, Math.atan2(b.vx, b.vz), FACE_RATE * dt);
  if (sp > 1 && b.dashT <= 0) b.walk += dt * sp * 2.2;
}

function startDash(b, it) {
  let dx = it.mx, dz = it.mz;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) { dx = Math.sin(b.face); dz = Math.cos(b.face); } else { dx /= len; dz /= len; }
  b.dx = dx; b.dz = dz;
  b.dashT = tune.mgDashTime;
  b.dashCd = tune.mgDashCooldown;
  b.dashBuf = 0;
  b.sq = -0.55; b.sqV = 0;               // flatten and stretch into the dash, spring back
  Art.burst(b.x, b.z, 'dust');
  if (b.human) {
    sfx([[0, 330, 0.06, 'triangle', 0.18], [0.05, 520, 0.08, 'triangle', 0.14]]);
    Art.shake(b.pullFrac > 0 ? 0.15 : 0.06); // breaking free of suction kicks harder
  }
}

function suction(b) {
  const n = nozzle(), R = tune.mgSuckRadius;
  const dx = n.x - b.x, dz = n.z - b.z, d = Math.hypot(dx, dz);
  if (d >= R || d < 1e-4) return { x: 0, z: 0, frac: 0 };
  const frac = clamp((R - d) / Math.max(0.001, R - tune.mgCatchRadius), 0, 1);
  const s = tune.mgSuckPull * frac;
  return { x: dx / d * s, z: dz / d * s, frac };
}

function clampToRug(b) {
  const r = radius(b);
  b.x = clamp(b.x, -S.w / 2 + r, S.w / 2 - r);
  b.z = clamp(b.z, -S.d / 2 + r, S.d / 2 - r);
}

/** Soft circle separation between bunnies, and a hard push out of the Vacuum's body. */
function separate(dt) {
  const k = 1 - Math.exp(-dt * knob('mgBunnyPush'));
  const live = S.b.filter(active);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], c = live[j];
      let dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz);
      const minD = radius(a) + radius(c);
      if (d >= minD) continue;
      if (d < 1e-4) { dx = 1; dz = 0; d = 1; } // exactly stacked: split along x (lower seat goes left)
      const push = (minD - Math.min(d, minD)) * 0.5 * k;
      const ux = dx / d, uz = dz / d;
      a.x -= ux * push; a.z -= uz * push;
      c.x += ux * push; c.z += uz * push;
    }
  }
  const v = S.vac, bodyR = knob('mgVacBodyRadius');
  for (const b of live) {
    const dx = b.x - v.x, dz = b.z - v.z, d = Math.hypot(dx, dz), minD = bodyR + radius(b);
    if (d < minD && d > 1e-4) { b.x = v.x + dx / d * minD; b.z = v.z + dz / d * minD; }
    clampToRug(b);
  }
}

// ---- the Vacuum ----------------------------------------------------------------------------
/** Prey = the live bunny with the best (fluff * weight - distance to the nozzle). */
function pickTarget() {
  const n = nozzle(), wgt = knob('mgVacFluffWeight');
  let best = -1, bestScore = -Infinity;
  for (const b of S.b) {
    if (!active(b)) continue;
    const s = b.fluff * wgt - Math.hypot(b.x - n.x, b.z - n.z);
    if (s > bestScore) { bestScore = s; best = b.seat; }
  }
  S.vac.target = best;
  S.vac.retarget = knob('mgVacRetarget') * (0.8 + 0.4 * rng());
  S.vac.sweep = rng() * Math.PI * 2;
}

function updateVacuum(dt) {
  const v = S.vac;
  v.speed = lerp(tune.mgVacSpeed, tune.mgVacSpeedEnd, clamp(S.playT / tune.mgDuration, 0, 1));
  v.retarget -= dt;
  let prey = v.target >= 0 ? S.b[v.target] : null;
  if (v.retarget <= 0 || !prey || !active(prey)) { pickTarget(); prey = v.target >= 0 ? S.b[v.target] : null; }
  v.sweep += dt * knob('mgVacSweepRate');

  let aim;
  if (prey) {
    const dx = prey.x - v.x, dz = prey.z - v.z, d = Math.hypot(dx, dz);
    // Zig-zag sweep far out, committing to a straight line as it closes in.
    const commit = clamp((d - tune.mgSuckRadius * 0.6) / Math.max(0.001, tune.mgSuckRadius), 0, 1);
    aim = Math.atan2(dx, dz) + Math.sin(v.sweep) * knob('mgVacSweepAngle') * commit;
  } else {
    aim = Math.atan2(-v.x, -v.z); // nobody left: drift to the middle
  }
  const before = v.face;
  v.face = turnToward(v.face, aim, knob('mgVacTurnRate') * dt);
  // Slows while turning hard, so it can swing around instead of orbiting.
  const off = Math.abs(wrap(aim - before));
  const spd = v.speed * lerp(1, 0.5, off / Math.PI);
  v.x += Math.sin(v.face) * spd * dt;
  v.z += Math.cos(v.face) * spd * dt;
  const m = knob('mgVacBodyRadius');
  v.x = clamp(v.x, -S.w / 2 + m, S.w / 2 - m);
  v.z = clamp(v.z, -S.d / 2 + m, S.d / 2 - m);

  // Roar: rises as a bunny nears the nozzle.
  const n = nozzle();
  let near = Infinity;
  for (const b of S.b) if (active(b)) near = Math.min(near, Math.hypot(b.x - n.x, b.z - n.z));
  const span = Math.max(0.001, tune.mgSuckRadius * 1.2 - tune.mgCatchRadius);
  const want = Math.max(0.25, clamp(1 - (near - tune.mgCatchRadius) / span, 0, 1));
  v.act += (want - v.act) * (1 - Math.exp(-dt * 6));
}

function roar(dt) {
  const a = S.vac.act;
  Art.shake(knob('mgSuckShake') * a * a * dt);
  S.roarT -= dt;
  if (a > 0.45 && S.roarT <= 0) {
    tone(60 + 60 * a, 0.2, 'sawtooth', 0.04 + 0.08 * a);
    S.roarT = 0.16;
  }
}

function catches() {
  const n = nozzle(), R = tune.mgCatchRadius;
  for (const b of S.b) {
    if (!active(b)) continue;
    if (Math.hypot(b.x - n.x, b.z - n.z) >= R) continue;
    b.caught = true;
    b.outAt = S.playT;
    b.suckT = 0;
    b.dashT = 0; b.vx = 0; b.vz = 0;
    S.freeze = Math.max(S.freeze, knob('mgCatchFreeze'));
    S.vac.act = 1;
    Art.shake(0.25);
    tone(240, 0.12, 'sawtooth', 0.22);
  }
}

/** Spin-shrink into the nozzle, then gone: hidden, out, burst, shake, falling tone, message. */
function animateSucking(dt) {
  const T = Math.max(0.01, knob('mgSuckTime'));
  for (const b of S.b) {
    if (!b.caught || b.out) continue;
    b.suckT += dt;
    const k = clamp(b.suckT / T, 0, 1);
    const n = nozzle(), f = 1 - Math.exp(-dt * 12);
    b.x += (n.x - b.x) * f;
    b.z += (n.z - b.z) * f;
    b.spin += dt * (8 + 22 * k);
    b.shrink = 1 - k * k;
    b.y = 0.35 * k;
    if (k >= 1) {
      b.out = true;
      b.shrink = 0;
      Art.burst(n.x, n.z, 'dust');
      Art.shake(0.55);
      sfx([[0, 620, 0.1, 'square', 0.2], [0.09, 460, 0.1, 'square', 0.2],
           [0.18, 320, 0.1, 'square', 0.2], [0.27, 190, 0.22, 'square', 0.2]]);
      say(`${b.name} got sucked up!`, b.color);
      events.push({ type: 'suckedUp', id: b.id });
    }
  }
}

// ---- fluff ---------------------------------------------------------------------------------
function spawnFluff() {
  const n = nozzle(), clear = knob('mgFluffClear');
  let best = null, bestD = -1;
  for (let tries = 0; tries < 16; tries++) {
    const x = (rng() * 2 - 1) * (S.w / 2 - 1), z = (rng() * 2 - 1) * (S.d / 2 - 1);
    const dv = Math.hypot(x - n.x, z - n.z);
    const nearBunny = S.b.some(b => active(b) && Math.hypot(b.x - x, b.z - z) < 1.5);
    const nearFluff = S.fluff.some(f => Math.hypot(f.x - x, f.z - z) < 1.0);
    if (dv >= clear && !nearBunny && !nearFluff) { best = { x, z }; break; }
    if (dv > bestD) { bestD = dv; best = { x, z }; } // fallback: farthest from the nozzle
  }
  S.fluff.push({ id: S.nextFluff++, x: best.x, z: best.z });
}

function topUpFluff() {
  const want = Math.max(0, Math.round(tune.mgFluffCount));
  while (S.fluff.length < want) spawnFluff();
  if (S.fluff.length > want) S.fluff.length = want;
}

function collectFluff() {
  const fr = knob('mgFluffRadius');
  for (const b of S.b) {
    if (!active(b)) continue;
    const r = radius(b) + fr;
    for (let i = S.fluff.length - 1; i >= 0; i--) {
      const f = S.fluff[i];
      if (Math.hypot(f.x - b.x, f.z - b.z) >= r) continue;
      S.fluff.splice(i, 1);
      b.fluff++;
      b.sqV += 7; // little pop
      Art.burst(f.x, f.z, 'fluff');
      tone(1100 + 70 * (b.fluff % 5), 0.08, 'sine', b.human ? 0.12 : 0.05);
    }
  }
}

// ============================================================================================
// Bots: perceive (a stale snapshot, refreshed every reaction interval) -> decide -> steer
// ============================================================================================
function botIntent(b, dt) {
  const ai = b.ai, sk = clamp(tune.botSkill, 0, 1);
  ai.think -= dt;
  if (ai.fluffId >= 0 && !S.fluff.some(f => f.id === ai.fluffId)) {
    ai.think = Math.min(ai.think, 0.05 + 0.15 * (1 - sk)); // its fluff is gone: rethink soon
  }
  if (ai.think <= 0) botDecide(b, sk);

  let dx = 0, dz = 0;
  if (ai.mode === 'flee') { dx = ai.flee.x; dz = ai.flee.z; }
  else if (ai.want) {
    dx = ai.want.x - b.x; dz = ai.want.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) { const r = rotate(dx / d, dz / d, ai.jit); dx = r.x; dz = r.z; } else { dx = 0; dz = 0; }
  }
  const a = 1 - Math.exp(-dt / Math.max(0.005, lerp(knob('mgBotSteerSlow'), knob('mgBotSteerFast'), sk)));
  ai.dir.x += (dx - ai.dir.x) * a;
  ai.dir.z += (dz - ai.dir.z) * a;
  const len = Math.hypot(ai.dir.x, ai.dir.z);
  const mx = len > 1 ? ai.dir.x / len : ai.dir.x, mz = len > 1 ? ai.dir.z / len : ai.dir.z;
  const dash = ai.dash;
  ai.dash = false;
  return { mx, mz, dash };
}

function botDecide(b, sk) {
  const ai = b.ai, v = S.vac, n = nozzle();
  const fx = Math.sin(v.face), fz = Math.cos(v.face);
  const tx = b.x - n.x, tz = b.z - n.z, d = Math.max(0.001, Math.hypot(tx, tz));
  const suckR = tune.mgSuckRadius;
  let danger = suckR * lerp(knob('mgBotDangerLo'), knob('mgBotDangerHi'), sk);
  const facing = (fx * tx + fz * tz) / d;            // 1 = the nozzle points right at me
  if (facing > 0.3) danger *= 1 + 0.3 * sk;          // sharp bots respect a charging Vacuum
  // Hysteresis: start fleeing at danger, stop at 1.2x, so bots don't flicker at the line.
  if (ai.mode === 'flee') { if (d > danger * 1.2) ai.mode = 'seek'; }
  else if (d < danger) ai.mode = 'flee';
  ai.jit = (rng() * 2 - 1) * knob('mgBotJitter') * (1 - sk);

  if (ai.mode === 'flee') {
    let ax = tx / d, az = tz / d;
    // Side-step out of the nozzle's line: it turns slowly, so sideways beats straight away.
    let sx = fz, sz = -fx;
    if (sx * tx + sz * tz < 0) { sx = -sx; sz = -sz; }
    const side = (0.3 + 0.9 * sk) * Math.max(0, facing);
    ax += sx * side; az += sz * side;
    // Corners are traps: steer back toward open rug near the edges (sharp bots more so).
    const m = 3, ww = lerp(0.4, 1.4, sk), hw = S.w / 2, hd = S.d / 2;
    if (b.x > hw - m) ax -= ww * (b.x - (hw - m)) / m;
    if (b.x < -hw + m) ax += ww * (-hw + m - b.x) / m;
    if (b.z > hd - m) az -= ww * (b.z - (hd - m)) / m;
    if (b.z < -hd + m) az += ww * (-hd + m - b.z) / m;
    const len = Math.hypot(ax, az) || 1;
    const r = rotate(ax / len, az / len, ai.jit);
    ai.flee = { x: r.x, z: r.z };
    ai.want = null; ai.fluffId = -1;
    if (d < suckR * 1.05 && b.dashCd <= 0 && rng() < lerp(knob('mgBotDashLo'), knob('mgBotDashHi'), sk)) ai.dash = true;
  } else {
    // Nearest fluff, with fluff near the nozzle costed up (clumsy bots care less).
    const safeR = danger * 1.1, care = 0.3 + 0.7 * sk;
    let best = null, bestCost = Infinity;
    for (const f of S.fluff) {
      const cost = Math.hypot(f.x - b.x, f.z - b.z) + Math.max(0, safeR - Math.hypot(f.x - n.x, f.z - n.z)) * 3 * care;
      if (cost < bestCost) { bestCost = cost; best = f; }
    }
    if (best) { ai.want = { x: best.x, z: best.z }; ai.fluffId = best.id; }
    else { ai.want = { x: -n.x * 0.5, z: -n.z * 0.5 }; ai.fluffId = -1; } // no fluff: keep away
  }
  ai.think = lerp(knob('mgBotReactSlow'), knob('mgBotReactFast'), sk) * (0.75 + 0.5 * rng());
}

// ============================================================================================
// Visuals (game time only) and posing Art
// ============================================================================================
function animateVisuals(dt) {
  for (const b of S.b) {
    let target = 0;
    if (!b.caught) {
      const moving = S.phase === 'play' && Math.hypot(b.vx, b.vz) > 1 && b.dashT <= 0;
      b.y = moving ? 0.1 * Math.abs(Math.sin(b.walk)) : 0;
      if (moving) target = 0.12 * Math.sin(2 * b.walk);
      if (S.phase === 'play' && b.pullFrac > 0) target += 0.25 * b.pullFrac * Math.sin(S.t * 34 + b.seat); // tugged
      if (S.phase === 'results' && VacuumRun.places[0] === b.id) { // the winner hops
        b.y = 0.45 * Math.abs(Math.sin(S.phaseT * 6));
        target = 0.25 * Math.cos(S.phaseT * 12);
      }
    }
    const acc = -SQUASH_K * (b.sq - target) - SQUASH_C * b.sqV;
    b.sqV += acc * dt;
    b.sq = clamp(b.sq + b.sqV * dt, -1, 1);
  }
  const v = S.vac;
  if (S.phase === 'intro') v.act = 0.1 + 0.05 * Math.sin(S.t * 3);
  else if (S.phase === 'count') v.act += (0.4 - v.act) * (1 - Math.exp(-dt * 3));
  else if (S.phase === 'end' || S.phase === 'results') v.act += (0 - v.act) * (1 - Math.exp(-dt * 3));
}

function pose() {
  for (const b of S.b) {
    Art.bunny(b.id, {
      x: b.x, z: b.z, y: b.y, face: b.face, squash: b.sq,
      scale: baseScale(b) * b.shrink, spin: b.spin,
      visible: !b.out, out: b.out, turn: false,
    });
  }
  const v = S.vac;
  Art.hazard('vacuum', { x: v.x, z: v.z, face: v.face, act: clamp(v.act, 0, 1), visible: true, scale: VAC_SCALE });
  Art.fluff(S.fluff);
}

// ============================================================================================
// HUD (1280 x 720 logical). Owns the whole screen during the minigame.
// ============================================================================================
function label(c, s, x, y, size, color, align = 'center', bold = false, stroke = false) {
  c.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  c.textAlign = align;
  c.textBaseline = 'middle';
  if (stroke) {
    c.lineJoin = 'round';
    c.lineWidth = Math.max(3, size / 6);
    c.strokeStyle = 'rgba(24,14,8,0.92)';
    c.strokeText(s, x, y);
  }
  c.fillStyle = color;
  c.fillText(s, x, y);
}
function box(x, y, w, h, alpha) {
  if (typeof panel === 'function') return panel(x, y, w, h, alpha);
  const c = ctx; // fallback only if index.html has no panel() yet
  c.fillStyle = `rgba(40,28,20,${alpha === undefined ? 0.82 : alpha})`;
  c.fillRect(x, y, w, h);
}
function fluffIcon(c, x, y, r) {
  const puffs = [[-0.55, 0.15, 0.62], [0.5, 0.2, 0.6], [0, -0.3, 0.72]];
  c.lineWidth = 3;
  c.strokeStyle = 'rgba(40,26,18,0.9)';
  c.fillStyle = '#efe7f6';
  for (const p of puffs) { c.beginPath(); c.arc(x + p[0] * r, y + p[1] * r, p[2] * r, 0, Math.PI * 2); c.stroke(); }
  for (const p of puffs) { c.beginPath(); c.arc(x + p[0] * r, y + p[1] * r, p[2] * r, 0, Math.PI * 2); c.fill(); }
}
function dot(c, x, y, r, color) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = color; c.fill();
  c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.85)'; c.stroke();
}
function keyName(code) {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}
function moveName(k) {
  const dirs = [k.up, k.left, k.down, k.right];
  if (dirs.every(c => c && c.startsWith('Arrow'))) return 'Arrows';
  if (dirs.every(c => c && c.startsWith('Numpad'))) return 'Num ' + dirs.map(c => c.slice(6)).join('');
  const names = dirs.map(keyName);
  return names.every(s => s.length === 1) ? names.join('') : names.join('/');
}
const ordinal = i => (i + 1) + (['st', 'nd', 'rd'][i] || 'th');

/** Draws the minigame's whole HUD. */
function drawHud(c) {
  if (!S) return;
  c.save();
  drawTags(c);
  drawTopBar(c);
  drawMessages(c);
  if (S.phase === 'intro') drawIntro(c);
  else if (S.phase === 'count') drawCount(c);
  else if (S.phase === 'play' && S.playT < GO_SHOW) drawBig(c, 'GO!', 1 + 0.3 * (1 - S.playT / GO_SHOW));
  else if (S.phase === 'results' || S.phase === 'finished') drawResults(c);
  c.restore();
}

function drawTags(c) {
  if (S.phase === 'results' || S.phase === 'finished') return;
  for (const b of S.b) {
    if (b.caught) continue;
    const head = Art.project(b.x, 1.6 * baseScale(b), b.z);
    if (head && head.visible) label(c, b.name, head.x, head.y, 20, b.color, 'center', true, true);
    if (!b.human) continue;
    const foot = Art.project(b.x, 0, b.z);
    if (!foot || !foot.visible) continue;
    // Dash cooldown arc under the bunny: fills clockwise, a full ring with a light core = ready.
    const x = foot.x, y = foot.y + 22, r = 11;
    const ready = 1 - clamp(b.dashCd / Math.max(0.001, tune.mgDashCooldown), 0, 1);
    c.lineWidth = 5;
    c.strokeStyle = 'rgba(20,12,8,0.7)';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = b.color;
    c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + ready * Math.PI * 2); c.stroke();
    if (ready >= 1) { c.fillStyle = '#fff6e0'; c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2); c.fill(); }
  }
}

function drawTopBar(c) {
  // Timer, big, top centre.
  const TW = 150, tx = W / 2 - TW / 2;
  box(tx, 8, TW, 72);
  const remain = S.phase === 'play' ? Math.max(0, tune.mgDuration - S.playT)
    : (S.phase === 'intro' || S.phase === 'count') ? tune.mgDuration : 0;
  const secs = Math.ceil(remain - 1e-6);
  const low = S.phase === 'play' && secs <= 5;
  const pulse = low ? 1 + 0.15 * (1 - (remain % 1)) : 1;
  label(c, String(secs), W / 2, 45, Math.round(48 * pulse), low ? '#ff7a66' : '#fff6e0', 'center', true);

  // Fluff cards: first half left of the timer, the rest right of it.
  const n = S.b.length, L = Math.ceil(n / 2), R = n - L, gap = 8, ch = 64, cy = 12;
  const room = W / 2 - TW / 2 - 16 - 12;
  const cw = Math.min(124, (room - (Math.max(L, R) - 1) * gap) / Math.max(1, L));
  S.b.forEach((b, i) => {
    const x = i < L
      ? tx - 12 - (L - i) * cw - (L - i - 1) * gap
      : tx + TW + 12 + (i - L) * (cw + gap);
    c.globalAlpha = b.out ? 0.55 : 1;
    box(x, cy, cw, ch);
    c.fillStyle = b.color;
    c.fillRect(x + 6, cy + 5, cw - 12, 6);
    label(c, b.name, x + 10, cy + 25, 18, '#ffffff', 'left', true);
    fluffIcon(c, x + 20, cy + 47, 8);
    label(c, String(b.fluff), x + 36, cy + 47, 22, '#ffffff', 'left', true);
    if (b.caught) label(c, 'out', x + cw - 10, cy + 47, 18, '#ffb3a6', 'right', true);
    c.globalAlpha = 1;
  });
}

function drawMessages(c) {
  if (S.phase === 'results' || S.phase === 'finished') return;
  S.msgs.forEach((m, i) => {
    const y = H - 52 - (S.msgs.length - 1 - i) * 52;
    c.font = `bold 24px ${FONT}`;
    const w = c.measureText(m.text).width + 56;
    c.globalAlpha = clamp(m.t / 0.3, 0, 1);
    box(W / 2 - w / 2, y - 22, w, 44);
    dot(c, W / 2 - w / 2 + 20, y, 7, m.color);
    label(c, m.text, W / 2 + 10, y, 24, '#ffffff', 'center', true);
    c.globalAlpha = 1;
  });
}

function drawIntro(c) {
  const humans = S.b.filter(b => b.human), bots = S.b.filter(b => !b.human);
  const lines = humans.length + (bots.length ? 1 : 0);
  const h = 210 + lines * 36, y = H / 2 - h / 2 + 30;
  box(W / 2 - 340, y, 680, h);
  label(c, 'Vacuum Run', W / 2, y + 48, 56, '#ffe3a3', 'center', true);
  label(c, "Grab fluff. Don't get sucked up!", W / 2, y + 100, 26, '#ffffff');
  let ly = y + 146;
  for (const b of humans) {
    label(c, `${b.name}: ${moveName(b.keys)} move, ${keyName(b.keys.act)} dash`, W / 2, ly, 24, b.color, 'center', true, true);
    ly += 36;
  }
  if (bots.length) { label(c, 'Bots: ' + bots.map(b => b.name).join(', '), W / 2, ly, 20, '#e6dccd'); ly += 36; }
  if (humans.length) {
    const hint = humans.length === 1 ? `Press ${keyName(humans[0].keys.act)} to skip` : 'Press your dash key to skip';
    label(c, hint, W / 2, y + h - 26, 18, '#cfc3b1');
  }
}

function drawBig(c, s, k) {
  label(c, s, W / 2, H / 2, Math.round(140 * k), '#fff6e0', 'center', true, true);
}

function drawCount(c) {
  const step = knob('mgCountStep');
  const idx = clamp(Math.floor(S.phaseT / step), 0, 2);
  const f = (S.phaseT - idx * step) / step;     // 0..1 within this number
  drawBig(c, String(3 - idx), 1 + 0.4 * Math.pow(1 - f, 3)); // pops in, settles
}

function drawResults(c) {
  const places = VacuumRun.places;
  const n = places.length, rowH = 46;
  const h = 150 + n * rowH, y = Math.max(96, H / 2 - h / 2 + 30), x = W / 2 - 300;
  box(x, y, 600, h);
  label(c, 'Results', W / 2, y + 36, 40, '#ffe3a3', 'center', true);
  places.forEach((id, i) => {
    const b = S.b.find(o => o.id === id);
    const ry = y + 86 + i * rowH;
    label(c, ordinal(i), x + 40, ry, 26, i === 0 ? '#ffe3a3' : '#ffffff', 'left', true);
    dot(c, x + 120, ry, 10, b.color);
    label(c, b.name, x + 142, ry, 26, b.color, 'left', true, true);
    if (b.caught) label(c, 'sucked up', x + 330, ry, 18, '#ffb3a6', 'left');
    fluffIcon(c, x + 500, ry, 10);
    label(c, String(b.fluff), x + 520, ry, 26, '#ffffff', 'left', true);
  });
  label(c, 'Winner rolls first next round', W / 2, y + h - 40, 22, '#ffffff');
  const anyHuman = S.b.some(b => b.human);
  if (anyHuman && S.phase === 'results' && S.phaseT > RESULTS_MIN_SKIP) {
    label(c, 'Press your dash key to continue', W / 2, y + h - 14, 18, '#cfc3b1');
  }
}

// ============================================================================================
// Public API (ARCHITECTURE.md, "VacuumRun")
// ============================================================================================
/**
 * The all-player minigame.
 * @property {boolean} done   true once the results card has been shown and closed.
 * @property {number[]} places player ids, 1st place first (set when the results card opens).
 */
const VacuumRun = {
  done: false,
  places: [],
  /** Starts the minigame for `match`: arena mode, bunnies on the near side, the Vacuum far, intro. */
  start,
  /** Advances one fixed step (dt === STEP). Drives Art every step. */
  update,
  /** Draws the whole HUD for the minigame onto `ctx` (1280x720 logical pixels). */
  drawHud,
};
window.VacuumRun = VacuumRun;
})();
