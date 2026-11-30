// PROTOTYPE - NOT FOR PRODUCTION
// Dust Bunnies: the board phase (window.BoardGame).
// Implements brief.md "Board turns and movement", "Couch Change economy and Shiny Things",
// "House hazards" (thin) and "Items" (thin), to the BoardGame contract in ARCHITECTURE.md.
// One bunny at a time in match.order, then the house hazards act.
// All gameplay randomness reads rng(); all timing accumulates the fixed-step dt (no timers,
// no real clock). The round runs as one generator script stepped once per update(dt).
(function () {
'use strict';

// ==== Tuning added by this file ==============================================================
// Each reads CONFIG.<key> live once the integrator adds that key to config.js; until then the
// default here holds. Rules that already have a CONFIG key are read straight from tune.<key>.
function knob(key, def) {
  const c = window.CONFIG && window.CONFIG[key];
  return c && typeof c === 'object' && typeof c.value === 'number' ? c.value : def;
}
const K = {
  get turnZoom()       { return knob('turnZoom', 2.6); },       // camera zoom on the bunny whose turn it is
  get junctionZoom()   { return knob('junctionZoom', 1.8); },   // camera zoom while picking a way at a junction
  get chaseZoom()      { return knob('chaseZoom', 1.5); },      // camera zoom while the Dog or Cat chases a toy
  get hazardZoom()     { return knob('hazardZoom', 1); },       // camera zoom for the hazard phase
  get turnIntroTime()  { return knob('turnIntroTime', 0.7); },  // s the turn banner shows before input counts
  get hopHeight()      { return knob('hopHeight', 0.9); },      // units, top of a hop arc at scale 1
  get pushHopFactor()  { return knob('pushHopFactor', 0.6); },  // hop time x this when pushed back
  get dieHoldTime()    { return knob('dieHoldTime', 0.45); },   // s the landed die shows before moving
  get sneezeBack()     { return knob('sneezeBack', 3); },       // spaces Big Sneeze blows a rival back
  get crumbDice()      { return knob('crumbDice', 2); },        // dice rolled with Crumb Trail
  get eventPenny()     { return knob('eventPenny', 5); },       // change from "a penny under the cushion"
  get eventDraft()     { return knob('eventDraft', 2); },       // spaces "a draft" blows a bunny forward
  get eventSock()      { return knob('eventSock', 3); },        // change lost to "a lost sock"
  get dogDrift()       { return knob('dogDrift', 0.6); },       // chance per step the Dog heads for the leader
  get hazardHopTime()  { return knob('hazardHopTime', 0.3); },  // s per space the Dog/Cat roams
  get chaseHopTime()   { return knob('chaseHopTime', 0.13); },  // s per space when chasing a toy
  get vacuumHopTime()  { return knob('vacuumHopTime', 0.24); }, // s per space the Vacuum sweeps
  get hazardSpawnGap() { return knob('hazardSpawnGap', 5); },   // Dog/Cat start at least this many spaces from start
  get crowdRadius()    { return knob('crowdRadius', 0.75); },   // units bunnies sharing a space spread apart
};

// ==== Feel (visual/audio only, never gameplay) ===============================================
const FEEL = {
  shakeDie: 0.1, shakeSneeze: 0.3, shakeDog: 0.45, shakeCat: 0.3, shakeBuy: 0.55,
  shakeSweepStep: 0.25, shakeSweepHit: 0.6, shakeWarn: 0.35,
  hazardRest: 1.5,   // units a resting Dog/Cat sits off its space, so bunnies stay visible
  tagLift: 1.6,      // name tag height above a bunny, x its scale (ARCHITECTURE.md)
  bannerTime: 1.6,   // s the "X's turn" banner shows
};
const C = { ink: '#fff6e6', dim: '#e2d4bd', gold: '#ffd34d', good: '#9be37f', bad: '#ff7a66', warn: '#ff5a3c', dark: '#1d140e' };
const FB_DT = 1 / 60;
const SEP = '  \u00b7  '; // prompt separator (a middle dot, punctuation)

// ==== Safe access to globals owned by index.html and art.js ==================================
function art(fn, a, b, c) {
  const A = window.Art;
  if (A && typeof A[fn] === 'function') return A[fn](a, b, c);
  return undefined;
}
function snd(f, d, type, vol) { if (typeof tone === 'function') tone(f, d, type, vol); }
function hit(code) { return !!code && typeof pressed === 'function' && pressed(code); }
function logEvent(e) { if (typeof events !== 'undefined' && events && events.push) { e.round = match ? match.round : 0; events.push(e); } }
function fontFam() { return typeof FONT !== 'undefined' ? FONT : 'sans-serif'; }
function itemList() { return Array.isArray(window.ITEMS) ? window.ITEMS : []; }
function itemById(id) { return itemList().find(i => i.id === id) || null; }

// ==== State ==================================================================================
let match = null;
let G = null;                 // board graph: {board, byId, prev, adj}
let builtBoard = null;        // the board Art.buildBoard was last called with
let script = null;            // the round's generator
const tasks = [];             // background generators (sounds, flights) stepped every update
let phase = 'idle';           // 'start'|'intro'|'choose'|'items'|'target'|'think'|'roll'|'move'|'junction'|'buy'|'effect'|'hazards'|'done'
let activeId = null;          // whose turn (ring glow, prompt bar)
let usedItem = false;
let time = 0;                 // visual time for HUD pulses
let msg = null;               // centre message {text, sub, color, t, dur}
let banner = null;            // turn banner {text, sub, color, t}
const ui = { menu: null, target: null, junction: null, buy: null, steps: 0, dice: [] };
const vis = {};               // per-bunny visual state {x,z,y,face,squash,spin,scale,pop,landT,ctrl}
const hz = {};                // per-hazard visual state {x,z,face,act,boost,visible}
const die = { visible: false, rolling: false, value: 1 };
const shinyVis = { visible: true };
let cam = { x: 0, z: 0, zoom: 1 };
let camFn = null;             // () => {x,z}: what the camera follows, or null for cam.x/z
let warnShown = null;
let roaring = false;
let hopCount = 0;

// ==== Board graph ===========================================================================
function buildGraph(board) {
  const byId = {}, prev = {}, adj = {};
  board.nodes.forEach(n => { byId[n.id] = n; prev[n.id] = []; adj[n.id] = []; });
  board.nodes.forEach(n => n.next.forEach(t => {
    prev[t].push(n.id);
    if (!adj[n.id].includes(t)) adj[n.id].push(t);
    if (!adj[t].includes(n.id)) adj[t].push(n.id);
  }));
  G = { board, byId, prev, adj };
}
function node(id) { return G.byId[id]; }
function posOf(id) { const n = G.byId[id]; return n ? { x: n.x, z: n.z } : { x: 0, z: 0 }; }
function prevOf(id) { const p = G.prev[id]; return p && p.length ? p[0] : id; } // p[0]: the main loop
function fwdNbrs(id) { return node(id) ? node(id).next : []; }
function undNbrs(id) { return G.adj[id] || []; }
function bfs(from, nbrs) { // -> {dist, from}
  const dist = { [from]: 0 }, par = {}, q = [from];
  while (q.length) {
    const a = q.shift();
    for (const b of nbrs(a)) if (dist[b] === undefined) { dist[b] = dist[a] + 1; par[b] = a; q.push(b); }
  }
  return { dist, par };
}
function dist(a, b, nbrs) { const d = bfs(a, nbrs).dist[b]; return d === undefined ? Infinity : d; }
function undDist(a, b) { return dist(a, b, undNbrs); }
function fwdDist(a, b) { return dist(a, b, fwdNbrs); }
function pathTo(a, b) { // shortest undirected path, excluding a
  if (a === b) return [];
  const { par } = bfs(a, undNbrs);
  if (par[b] === undefined) return [];
  const out = []; let c = b;
  while (c !== a) { out.unshift(c); c = par[c]; }
  return out;
}

// ==== Players ================================================================================
function players() { return match ? match.players : []; }
function playerById(id) { return players().find(p => p.id === id) || null; }
function others(p) { return players().filter(o => o !== p); }
function bunniesAt(id) { return players().filter(p => p.node === id); }
function orderIdx(p) { const i = match.order.indexOf(p.id); return i < 0 ? 99 : i; }
/** The leader of a list: most Shinys, then most change, then earliest in turn order. */
function leaderOf(list) {
  const s = list.slice().sort((a, b) => (b.shinys - a.shinys) || (b.change - a.change) || (orderIdx(a) - orderIdx(b)));
  return s[0] || null;
}
/** The leading rival of p who is not protected from `kind` (dog/cat), or null. */
function leadingRival(p, kind) { return leaderOf(others(p).filter(o => !(o.protect && o.protect[kind]))); }
function scaleOf(p) { return 1 + tune.growPerShiny * p.shinys; }
function hazardsOn() { return !!tune.hazardsOn; }
function hazardsAwake() { return hazardsOn() && match.round >= tune.hazardStartRound; }
function totalRounds() { return match.rounds || tune.rounds; }
function isSpring(round) { return tune.springCleaningRounds > 0 && round > totalRounds() - tune.springCleaningRounds; }
function playerLabel(p) {
  if (!p.human) return 'Bot';
  const i = typeof KEYSETS !== 'undefined' ? KEYSETS.indexOf(p.keys) : -1;
  return i >= 0 ? 'Player ' + (i + 1) : 'Player';
}

// ==== Key labels =============================================================================
/** Readable name for a KeyboardEvent.code: 'Space', 'E', 'Up', 'Num 8'. */
function keyName(code) {
  if (!code) return '?';
  if (code === 'Space') return 'Space';
  if (code.startsWith('Arrow')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code.replace(/(Left|Right)$/, ' $1');
}
function pairName(k) {
  if (k.left === 'ArrowLeft' && k.right === 'ArrowRight') return 'Left/Right';
  return keyName(k.left) + '/' + keyName(k.right);
}
function fmtDesc(item) {
  return String(item.desc || '').replace(/\{(\w+)\}/g, (m, key) => {
    if (key in K) return String(K[key]);
    if (window.CONFIG && window.CONFIG[key]) return String(tune[key]);
    return m;
  });
}

// ==== Coroutine helpers ======================================================================
function* wait(sec) { let t = 0; while (t < sec) t += (yield) || FB_DT; }
function spawn(gen) { tasks.push(gen); return gen; }
function stepTasks(dt) {
  for (let i = 0; i < tasks.length; i++) if (tasks[i].next(dt).done) { tasks.splice(i, 1); i--; }
}
function* join(gens) { while (gens.some(g => tasks.includes(g))) yield; }
function* allTasks() { while (tasks.length) yield; }
function* notes(freqs, gap, type, vol) { for (const f of freqs) { snd(f, gap * 1.6, type, vol); yield* wait(gap); } }
function say(text, sub, color, dur) {
  msg = { text, sub: sub || '', color: color || C.ink, t: 0, dur: dur === undefined ? tune.messageTime : dur };
}
function* sayWait(text, sub, color, dur) { say(text, sub, color, dur); yield* wait(msg.dur); }
function camOn(p, zoom) { camFn = () => vis[p.id]; cam.zoom = zoom; }
function camAt(x, z, zoom) { camFn = null; cam = { x, z, zoom }; }

// ==== Visual state ===========================================================================
function hazardRest(kind, id) {
  const n = node(id); if (!n) return { x: 0, z: 0 };
  const nx = posOf(n.next[0]);
  let dx = nx.x - n.x, dz = nx.z - n.z; const l = Math.hypot(dx, dz) || 1;
  let px = -dz / l, pz = dx / l;                          // perpendicular to the path
  if (px * n.x + pz * n.z < 0) { px = -px; pz = -pz; }    // pointing away from the board centre
  const side = kind === 'cat' ? -1 : 1;                   // Dog outside, Cat inside
  return { x: n.x + px * FEEL.hazardRest * side, z: n.z + pz * FEEL.hazardRest * side };
}
function resetVisuals() {
  players().forEach(p => {
    const q = posOf(p.node);
    vis[p.id] = { x: q.x, z: q.z, y: 0, face: 0, squash: 0, spin: 0, scale: scaleOf(p), pop: 0, landT: 1, ctrl: false };
  });
  ['dog', 'cat'].forEach(k => {
    const h = match.hazards[k];
    const r = h ? hazardRest(k, h.node) : { x: 0, z: 0 };
    hz[k] = { x: r.x, z: r.z, face: 0, act: 0, boost: 0, visible: !!h && hazardsOn() };
  });
  hz.vacuum = { x: 0, z: 0, face: 0, act: 0, boost: 0, visible: false };
  die.visible = false; shinyVis.visible = match.shinyNode !== null && match.shinyNode !== undefined;
}

// ==== Movement animations ====================================================================
/** Hop one bunny to a node: crouch, arc, land with squash, dust and a soft tone. */
function* hop(p, toId, dur, o) {
  o = o || {};
  const v = vis[p.id], b = posOf(toId), sx = v.x, sz = v.z, dx = b.x - sx, dz = b.z - sz;
  if (dx * dx + dz * dz > 1e-6) v.face = o.back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz);
  v.ctrl = true;
  const H = K.hopHeight * v.scale, g = 0.18;
  let t = 0;
  while (t < dur) {
    t += (yield) || FB_DT;
    const k = Math.min(1, t / dur);
    if (k < g) { v.squash = -0.45 * (1 - k / g); v.y = 0; continue; }
    const u = (k - g) / (1 - g);
    v.x = sx + dx * u; v.z = sz + dz * u;
    v.y = 4 * H * u * (1 - u);
    v.squash = 0.3 * Math.sin(Math.PI * u);
    v.spin = o.spin ? u * Math.PI * 2 : 0;
  }
  v.x = b.x; v.z = b.z; v.y = 0; v.squash = 0; v.spin = 0; v.landT = 0; v.ctrl = false;
  hopCount++;
  art('burst', b.x, b.z, 'dust');
  snd(o.back ? 300 : 480 + (hopCount % 3) * 60, 0.05, 'triangle', 0.12);
}
/** Fly a bunny in a high tumbling arc to a node (swaps, the Vacuum blowing it to start). */
function* fly(p, toId, dur, height, spins) {
  const v = vis[p.id], b = posOf(toId), sx = v.x, sz = v.z;
  v.ctrl = true;
  let t = 0;
  while (t < dur) {
    t += (yield) || FB_DT;
    const k = Math.min(1, t / dur), e = k * k * (3 - 2 * k);
    v.x = sx + (b.x - sx) * e; v.z = sz + (b.z - sz) * e;
    v.y = 4 * height * k * (1 - k); v.spin = k * Math.PI * 2 * spins; v.squash = 0.2;
  }
  v.x = b.x; v.z = b.z; v.y = 0; v.spin = 0; v.squash = 0; v.landT = 0; v.ctrl = false;
  art('burst', b.x, b.z, 'dust'); snd(220, 0.08, 'triangle', 0.15);
}
/** Push a bunny back n spaces along the board (backwards against `next`). */
function* pushBack(p, n, o) {
  for (let i = 0; i < n; i++) {
    const to = prevOf(p.node);
    yield* hop(p, to, tune.hopTime * K.pushHopFactor, { back: true, spin: o && o.spin });
    p.node = to;
  }
}
/** Move a hazard one space (Dog/Cat to its rest spot by a node; Vacuum over the node). */
function* hazardHop(kind, toId, dur) {
  const h = hz[kind];
  const b = kind === 'vacuum' ? posOf(toId) : hazardRest(kind, toId);
  const sx = h.x, sz = h.z, dx = b.x - sx, dz = b.z - sz;
  if (dx * dx + dz * dz > 1e-6) h.face = Math.atan2(dx, dz);
  if (kind === 'dog') snd(90, 0.07, 'triangle', 0.18);
  if (kind === 'cat') snd(1300, 0.03, 'sine', 0.06);
  let t = 0;
  while (t < dur) {
    t += (yield) || FB_DT;
    const k = Math.min(1, t / dur), e = k * k * (3 - 2 * k);
    h.x = sx + dx * e; h.z = sz + dz * e;
    h.act = Math.max(h.act, 0.35 * Math.sin(Math.PI * k));
  }
  h.x = b.x; h.z = b.z;
}

// ==== Hazard hits ============================================================================
function* dogHit(t) {
  const lost = Math.min(t.change, tune.dogLoss);
  t.change -= lost;
  const v = vis[t.id];
  hz.dog.boost = 1; art('burst', v.x, v.z, 'change'); art('shake', FEEL.shakeDog);
  spawn(notes([150, 120], 0.1, 'square', 0.3));
  logEvent({ type: 'hazard', kind: 'dog', player: t.id, lost });
  say('The Dog chases ' + t.name + '!',
    (lost ? '-' + lost + ' change, chased back ' : 'Chased back ') + tune.dogKnockBack + ' spaces', C.bad);
  yield* wait(0.25);
  yield* pushBack(t, tune.dogKnockBack, { spin: false });
  yield* wait(tune.messageTime * 0.6);
}
function* catHit(t) {
  const n = Math.min(t.shinys, tune.catSteal);
  const v = vis[t.id];
  hz.cat.boost = 1;
  if (n > 0) {
    t.shinys -= n;
    art('burst', v.x, v.z, 'shiny'); art('shake', FEEL.shakeCat);
    spawn(notes([700, 520, 380], 0.07, 'triangle', 0.22));
    logEvent({ type: 'hazard', kind: 'cat', player: t.id, shinys: n });
    say('The Cat bats away ' + t.name + "'s Shiny!", n > 1 ? n + ' Shinys gone' : 'One Shiny gone', C.bad);
  } else {
    snd(800, 0.08, 'sine', 0.12);
    say('The Cat sniffs ' + t.name, 'Nothing shiny to bat away', C.dim);
  }
  yield* wait(tune.messageTime * 0.8);
}
/** A Tennis Ball / Laser Pointer chase: the hazard runs to the target and reaches it. */
function* hazardChase(kind, target) {
  const h = match.hazards[kind];
  hz[kind].visible = true;
  camFn = () => hz[kind]; cam.zoom = K.chaseZoom;
  for (const id of pathTo(h.node, target.node)) {
    yield* hazardHop(kind, id, K.chaseHopTime);
    h.prev = h.node; h.node = id;
  }
  camOn(target, K.chaseZoom);
  if (kind === 'dog') yield* dogHit(target); else yield* catHit(target);
}

// ==== Items ==================================================================================
function itemPool() { return itemList().filter(i => i.kind !== 'counter' || hazardsOn()); }
/** Run an item's effect for p. Returns {dice} for Crumb Trail, else {}. */
function* useItem(p, item, targetId) {
  const i = p.items.indexOf(item.id);
  if (i >= 0) p.items.splice(i, 1);
  const target = targetId === null || targetId === undefined ? null : playerById(targetId);
  logEvent({ type: 'item', player: p.id, item: item.id, target: target ? target.id : null });
  const v = vis[p.id];
  v.pop = 0.25; art('burst', v.x, v.z, 'fluff');
  spawn(notes([740, 990], 0.07, 'triangle', 0.22));
  phase = 'effect';
  if (item.kind === 'sneeze' && target) {
    say(p.name + ': Big Sneeze!', target.name + ' is blown back ' + K.sneezeBack + ' spaces', C.gold);
    snd(160, 0.3, 'sawtooth', 0.2); art('shake', FEEL.shakeSneeze);
    camOn(target, K.turnZoom * 0.8);
    yield* wait(0.35);
    yield* pushBack(target, K.sneezeBack, { spin: true });
    yield* wait(tune.messageTime * 0.5);
    return {};
  }
  if (item.kind === 'dice') {
    yield* sayWait('Crumb Trail!', p.name + ' rolls ' + K.crumbDice + ' dice this turn', C.gold, tune.messageTime * 0.8);
    return { dice: Math.max(1, Math.round(K.crumbDice)) };
  }
  if (item.kind === 'counter') {
    p.protect[item.counters] = true;
    if (item.counters === 'vacuum') {
      yield* sayWait(p.name + ' is taped down!', 'The Vacuum cannot take them this round', C.gold);
      return {};
    }
    const kind = item.counters, rival = leadingRival(p, kind);
    say(kind === 'dog' ? p.name + ' throws a Tennis Ball!' : p.name + ' clicks the Laser Pointer!',
      rival ? (kind === 'dog' ? 'The Dog chases it to ' : 'The Cat chases the dot onto ') + rival.name
            : (kind === 'dog' ? 'The Dog chases it round the room' : 'The Cat chases the dot round the room'), C.gold);
    yield* wait(tune.messageTime * 0.7);
    if (rival && match.hazards[kind]) yield* hazardChase(kind, rival);
    return {};
  }
  return {};
}

// ==== Bot decisions (utility scores, scaled by botSkill) =====================================
function threat(r) { // how much a rival is worth slowing down
  const d = fwdDist(r.node, match.shinyNode);
  return r.shinys * 10 + (r.change >= tune.shinyCost ? 5 : 0) + (d <= tune.diceSides ? 5 : 0);
}
function botPickItem(p) {
  if (!p.items.length) return null;
  const skill = tune.botSkill, cost = tune.shinyCost, H = match.hazards;
  let best = null;
  for (const id of p.items) {
    const it = itemById(id); if (!it) continue;
    let s = 0, target = null;
    if (it.kind === 'sneeze') {
      const rs = others(p).slice().sort((a, b) => threat(b) - threat(a));
      if (rs.length) { target = rs[0].id; s = threat(rs[0]) >= 10 ? 0.85 : 0.35; }
    } else if (it.kind === 'dice') {
      const d = fwdDist(p.node, match.shinyNode);
      s = p.change >= cost ? (d > tune.diceSides * 0.6 ? 0.9 : 0.4) : 0.3;
    } else if (it.counters === 'dog' && H.dog) {
      const near = undDist(H.dog.node, p.node) <= tune.dogSteps + 2 && hazardsAwake();
      const r = leadingRival(p, 'dog');
      s = near && p.change > 0 ? 0.85 : (r && r.change >= cost ? 0.55 : 0.2);
    } else if (it.counters === 'cat' && H.cat) {
      const near = undDist(H.cat.node, p.node) <= tune.catSteps + 2 && hazardsAwake();
      const r = leadingRival(p, 'cat');
      s = near && p.shinys > 0 ? 0.85 : (r && r.shinys > 0 ? 0.65 : 0.15);
    } else if (it.counters === 'vacuum') {
      const warn = (H.vacuum && H.vacuum.warn) || [];
      const stake = p.shinys > 0 || p.change >= tune.vacuumLossChange;
      s = warn.length && stake ? (warn.includes(p.node) ? 0.9 : 0.45) : 0.05;
    }
    s += (rng() - 0.5) * (1 - skill) * 0.6; // clumsier bots misjudge
    if (!best || s > best.s) best = { s, item: it, target };
  }
  return best && best.s >= 0.55 ? best : null;
}
function botJunction(p, opts) {
  const smart = rng() < 0.5 + 0.5 * tune.botSkill;
  if (smart && p.change >= tune.shinyCost) {
    let bi = 0, bd = Infinity;
    opts.forEach((o, i) => { const d = fwdDist(o, match.shinyNode); if (d < bd) { bd = d; bi = i; } });
    return bi;
  }
  return Math.floor(rng() * opts.length);
}

// ==== Turn pieces ============================================================================
function* humanTarget(p, item) {
  const rivals = others(p).slice().sort((a, b) => vis[a.id].x - vis[b.id].x);
  if (!rivals.length) return null;
  let sel = Math.max(0, rivals.indexOf(leaderOf(rivals)));
  ui.target = { item, sel, ids: rivals.map(r => r.id) };
  phase = 'target';
  for (;;) {
    camOn(rivals[sel], K.turnZoom * 0.8);
    ui.target.sel = sel;
    yield;
    const k = p.keys;
    if (hit(k.left)) { sel = (sel + rivals.length - 1) % rivals.length; snd(660, 0.04, 'square', 0.1); }
    else if (hit(k.right)) { sel = (sel + 1) % rivals.length; snd(660, 0.04, 'square', 0.1); }
    else if (hit(k.down)) { ui.target = null; camOn(p, K.turnZoom); snd(300, 0.05, 'square', 0.1); return null; }
    else if (hit(k.act)) { ui.target = null; return rivals[sel].id; }
  }
}
function* humanItems(p) {
  ui.menu = { sel: 0 };
  phase = 'items';
  snd(700, 0.05, 'triangle', 0.15);
  for (;;) {
    yield;
    const k = p.keys, n = p.items.length;
    if (!n) { ui.menu = null; return null; }
    ui.menu.sel = Math.min(ui.menu.sel, n - 1);
    if (hit(k.left)) { ui.menu.sel = (ui.menu.sel + n - 1) % n; snd(660, 0.04, 'square', 0.1); }
    else if (hit(k.right)) { ui.menu.sel = (ui.menu.sel + 1) % n; snd(660, 0.04, 'square', 0.1); }
    else if (hit(k.down)) { ui.menu = null; snd(300, 0.05, 'square', 0.1); return null; }
    else if (hit(k.act)) {
      const item = itemById(p.items[ui.menu.sel]);
      if (!item) continue;
      let target = null;
      if (item.target) {
        ui.menu.hidden = true;
        target = yield* humanTarget(p, item);
        if (!ui.menu) return null;
        ui.menu.hidden = false;
        if (target === null) { phase = 'items'; continue; }
      }
      ui.menu = null;
      return yield* useItem(p, item, target);
    }
  }
}
function* rollDice(p, count) {
  phase = 'roll'; ui.dice = [];
  let total = 0;
  const sides = Math.max(2, Math.round(tune.diceSides));
  for (let d = 0; d < count; d++) {
    die.visible = true; die.rolling = true;
    let t = 0, flip = 0;
    snd(500, 0.06, 'square', 0.15);
    while (t < tune.rollTime) {
      const dt = (yield) || FB_DT;
      t += dt; flip -= dt;
      if (flip <= 0) { flip = 0.07; die.value = ((die.value + 2) % sides) + 1; snd(1200, 0.02, 'square', 0.05); }
    }
    const value = 1 + Math.floor(rng() * sides);
    die.rolling = false; die.value = value; ui.dice.push(value); total += value;
    art('shake', FEEL.shakeDie); snd(400 + value * 50, 0.1, 'square', 0.2);
    yield* wait(K.dieHoldTime);
  }
  die.visible = false;
  return total;
}
function describeBranches(n, opts) {
  const names = G.board.branchNames && G.board.branchNames[n.id];
  const toStart = opts.map(o => fwdDist(o, G.board.start));
  const longest = Math.max.apply(null, toStart), allSame = toStart.every(d => d === toStart[0]);
  const toShiny = opts.map(o => fwdDist(o, match.shinyNode));
  const nearest = Math.min.apply(null, toShiny), uniqueNear = toShiny.filter(d => d === nearest).length === 1;
  return opts.map((o, i) => {
    let s = names && names[n.next.indexOf(o)];
    if (!s) s = allSame ? 'this way' : (toStart[i] === longest ? 'along the loop' : 'the shortcut');
    if (uniqueNear && toShiny[i] === nearest) s += ', toward the Shiny';
    return s;
  });
}
function* chooseJunction(p, n, auto) {
  const opts = n.next.slice().sort((a, b) => posOf(a).x - posOf(b).x); // screen left first
  if (auto) return opts[Math.floor(rng() * opts.length)];
  ui.junction = { opts, desc: describeBranches(n, opts), sel: 0 };
  cam.zoom = K.junctionZoom;
  if (!p.human) {
    phase = 'think';
    yield* wait(tune.botThink);
    ui.junction.sel = botJunction(p, opts);
    yield* wait(0.3);
  } else {
    phase = 'junction';
    for (;;) {
      yield;
      const k = p.keys;
      if (hit(k.left)) { ui.junction.sel = Math.max(0, ui.junction.sel - 1); snd(660, 0.04, 'square', 0.1); }
      else if (hit(k.right)) { ui.junction.sel = Math.min(opts.length - 1, ui.junction.sel + 1); snd(660, 0.04, 'square', 0.1); }
      else if (hit(k.act)) break;
    }
  }
  const pick = opts[ui.junction.sel];
  ui.junction = null; cam.zoom = K.turnZoom; phase = 'move';
  return pick;
}
function pickShinySpot(from) {
  const spots = G.board.shinySpots && G.board.shinySpots.length ? G.board.shinySpots : G.board.nodes.map(n => n.id);
  const taken = new Set(players().map(p => p.node));
  const free = spots.filter(id => id !== from && !taken.has(id));
  // Contested: the spot (at least shinyMinMove from the old one) that the most bunnies have
  // between shinyMinMove and shinyMaxMove spaces ahead of them, so the race for it stays open and
  // the minigame's Couch Change decides who can pay when they get there. On a loop a bunny that
  // passed a Shiny can't come back round in a short match; this keeps every bunny in the race.
  const reach = id => players().filter(p => { const d = fwdDist(p.node, id); return d >= tune.shinyMinMove && d <= tune.shinyMaxMove; }).length;
  let cands = free.filter(id => undDist(from, id) >= tune.shinyMinMove);
  if (cands.length) {
    const scored = cands.map(id => ({ id, n: reach(id) }));
    const best = Math.max(...scored.map(s => s.n));
    if (best > 0) cands = scored.filter(s => s.n === best).map(s => s.id);
  }
  if (!cands.length) { // no spot far enough by path: take the far third by straight line
    const f = posOf(from);
    const byFar = free.slice().sort((a, b) => Math.hypot(posOf(b).x - f.x, posOf(b).z - f.z) - Math.hypot(posOf(a).x - f.x, posOf(a).z - f.z));
    cands = byFar.slice(0, Math.max(1, Math.ceil(byFar.length / 3)));
  }
  if (!cands.length) return from;
  return cands[Math.floor(rng() * cands.length)];
}
function* relocateShiny(p) {
  const to = pickShinySpot(match.shinyNode);
  shinyVis.visible = false; snd(1100, 0.12, 'sine', 0.15);
  yield* wait(0.35);
  match.shinyNode = to;
  shinyVis.visible = true;
  const q = posOf(to);
  art('burst', q.x, q.z, 'shiny');
  camAt(q.x, q.z, K.chaseZoom);
  yield* sayWait('The Shiny scurries off', 'Look for it here', C.ink, tune.messageTime * 0.9);
  camOn(p, K.turnZoom);
}
function* shinyStop(p) {
  const cost = tune.shinyCost;
  camOn(p, K.turnZoom);
  if (p.change < cost) {
    yield* sayWait('The Shiny costs ' + cost, p.name + ' has only ' + p.change + ' change', C.dim, tune.messageTime * 0.8);
    return;
  }
  let buy = true;
  if (p.human) {
    phase = 'buy'; ui.buy = { cost };
    for (;;) {
      yield;
      if (hit(p.keys.act)) { buy = true; break; }
      if (hit(p.keys.down)) { buy = false; break; }
    }
    ui.buy = null;
  } else {
    phase = 'think';
    yield* wait(tune.botThink);
  }
  phase = 'effect';
  if (!buy) { yield* sayWait('Skipped the Shiny', '', C.dim, 0.8); phase = 'move'; return; }
  p.change -= cost; p.shinys += 1;
  logEvent({ type: 'buy', player: p.id, node: p.node, cost, shinys: p.shinys });
  const v = vis[p.id];
  v.pop = 0.45; art('burst', v.x, v.z, 'shiny'); art('shake', FEEL.shakeBuy);
  spawn(notes([523, 659, 784, 1047, 1319], 0.08, 'square', 0.18));
  yield* sayWait(p.name + ' got a Shiny Thing!', p.shinys + (p.shinys === 1 ? ' Shiny Thing' : ' Shiny Things'), C.gold, tune.messageTime * 1.3);
  yield* relocateShiny(p);
  phase = 'move';
}
/** Move p forward `steps` spaces; junction choice; offer the Shiny when passing or landing. */
function* moveForward(p, steps, auto) {
  phase = 'move'; ui.steps = steps;
  while (steps > 0) {
    const n = node(p.node);
    if (!n || !n.next.length) break;
    const to = n.next.length > 1 ? yield* chooseJunction(p, n, auto) : n.next[0];
    phase = 'move';
    yield* hop(p, to, tune.hopTime);
    p.node = to; steps--; ui.steps = steps;
    if (to === match.shinyNode) yield* shinyStop(p);
  }
  ui.steps = 0;
}

// ==== Lost-and-Found events ==================================================================
const LOST_AND_FOUND = [
  { id: 'penny', ok: () => true, *run(p) {
    p.change += K.eventPenny; const v = vis[p.id];
    art('burst', v.x, v.z, 'change'); spawn(notes([660, 880, 1100], 0.07, 'triangle', 0.2));
    yield* sayWait('A penny under the cushion!', p.name + ' +' + K.eventPenny + ' change', C.good);
  } },
  { id: 'sock', ok: () => true, *run(p) {
    const lost = Math.min(p.change, K.eventSock); p.change -= lost; const v = vis[p.id];
    art('burst', v.x, v.z, 'dust'); snd(200, 0.2, 'sawtooth', 0.15);
    yield* sayWait('Tangled in a lost sock!', p.name + ' drops ' + lost + ' change', C.bad);
  } },
  { id: 'draft', ok: () => true, *run(p) {
    say('A draft blows you forward!', p.name + ' drifts ' + K.eventDraft + ' spaces', C.ink);
    snd(320, 0.4, 'sine', 0.12);
    yield* wait(tune.messageTime * 0.6);
    yield* moveForward(p, K.eventDraft, true);
  } },
  { id: 'swap', ok: p => others(p).length > 0, *run(p) {
    const os = others(p), o = os[Math.floor(rng() * os.length)];
    say('Static cling!', p.name + ' swaps places with ' + o.name, C.gold);
    snd(900, 0.15, 'square', 0.12);
    yield* wait(tune.messageTime * 0.5);
    const a = p.node, b = o.node;
    p.node = b; o.node = a;
    yield* join([spawn(fly(p, b, 0.7, 3, 1)), spawn(fly(o, a, 0.7, 3, 1))]);
    yield* wait(tune.messageTime * 0.4);
  } },
  { id: 'cat', ok: () => hazardsOn() && !!match.hazards.cat, *run(p) {
    say('The Cat is curious', 'It pads over next to ' + p.name, C.ink);
    const h = match.hazards.cat, nbrs = undNbrs(p.node);
    const to = nbrs.slice().sort((a, b) => undDist(h.node, a) - undDist(h.node, b))[0];
    hz.cat.visible = true;
    if (to !== undefined) {
      for (const id of pathTo(h.node, to)) { yield* hazardHop('cat', id, K.chaseHopTime); h.prev = h.node; h.node = id; }
    }
    hz.cat.boost = 0.6; snd(800, 0.1, 'sine', 0.12);
    yield* wait(tune.messageTime * 0.6);
  } },
];
function* lostAndFound(p) {
  const pool = LOST_AND_FOUND.filter(e => e.ok(p));
  const e = pool[Math.floor(rng() * pool.length)];
  logEvent({ type: 'lostAndFound', player: p.id, event: e.id });
  yield* e.run(p);
}

// ==== Landing ================================================================================
function* land(p) {
  phase = 'effect';
  const n = node(p.node), v = vis[p.id];
  if (n.kind === 'blue') {
    p.change += tune.blueGain;
    art('burst', v.x, v.z, 'change'); spawn(notes([660, 880], 0.07, 'triangle', 0.2)); v.pop = 0.15;
    yield* sayWait('+' + tune.blueGain + ' Couch Change', p.name + ' finds some change', C.good);
  } else if (n.kind === 'red') {
    const lost = Math.min(p.change, tune.redLoss); p.change -= lost;
    art('burst', v.x, v.z, 'dust'); snd(220, 0.18, 'sawtooth', 0.15);
    yield* sayWait('-' + lost + ' Couch Change', p.name + ' drops some down the cracks', C.bad);
  } else if (n.kind === 'item') {
    const pool = itemPool();
    if (!tune.itemsOn || !pool.length) yield* sayWait('An empty item space', 'Items are off this match', C.dim, tune.messageTime * 0.7);
    else if (p.items.length >= tune.maxItems) yield* sayWait('Pockets full!', p.name + ' can carry ' + tune.maxItems + ' items', C.dim);
    else {
      const it = pool[Math.floor(rng() * pool.length)];
      p.items.push(it.id);
      art('burst', v.x, v.z, 'fluff'); spawn(notes([523, 784, 1047], 0.07, 'triangle', 0.2)); v.pop = 0.2;
      logEvent({ type: 'itemFound', player: p.id, item: it.id });
      yield* sayWait(p.name + ' found ' + it.name + '!', fmtDesc(it), C.gold);
    }
  } else if (n.kind === 'event') {
    yield* lostAndFound(p);
    phase = 'effect';
  } else {
    yield* sayWait('Back at the start', '', C.dim, tune.messageTime * 0.6);
  }
  if (hazardsAwake()) { // landing on (or being moved onto) a hazard's space
    if (match.hazards.dog && match.hazards.dog.node === p.node && !p.protect.dog) yield* dogHit(p);
    if (match.hazards.cat && match.hazards.cat.node === p.node && !p.protect.cat) yield* catHit(p);
  }
}

// ==== One turn ===============================================================================
function* turn(p) {
  activeId = p.id; usedItem = false; ui.dice = []; ui.steps = 0;
  camOn(p, K.turnZoom);
  banner = { text: p.name + "'s turn", sub: playerLabel(p), color: p.color, t: 0 };
  spawn(notes([600, 900], 0.07, 'triangle', 0.18));
  phase = 'intro';
  yield* wait(K.turnIntroTime);
  let diceCount = 1;
  if (p.human) {
    phase = 'choose';
    for (;;) {
      yield;
      const k = p.keys;
      if (hit(k.act)) break;
      if (hit(k.up)) {
        if (usedItem) { say('One item per turn', '', C.dim, 0.9); snd(180, 0.08, 'square', 0.1); continue; }
        if (!p.items.length) { say('No items yet', 'Land on an item space to find one', C.dim, 1.0); snd(180, 0.08, 'square', 0.1); continue; }
        const res = yield* humanItems(p);
        if (res) { usedItem = true; if (res.dice) diceCount = res.dice; }
        camOn(p, K.turnZoom); phase = 'choose';
      }
    }
  } else {
    phase = 'think';
    yield* wait(tune.botThink);
    const pick = botPickItem(p);
    if (pick) {
      const res = yield* useItem(p, pick.item, pick.target);
      if (res && res.dice) diceCount = res.dice;
      camOn(p, K.turnZoom); phase = 'think';
      yield* wait(tune.botThink * 0.5);
    }
  }
  const total = yield* rollDice(p, diceCount);
  yield* moveForward(p, total, false);
  yield* land(p);
  yield* allTasks();
}

// ==== Hazard phase ===========================================================================
function dogNext(h) {
  const nb = undNbrs(h.node);
  let cands = nb.filter(n => n !== h.prev); if (!cands.length) cands = nb;
  const lead = leaderOf(players().filter(p => !p.protect.dog));
  if (lead && rng() < K.dogDrift) { const path = pathTo(h.node, lead.node); if (path.length) return path[0]; }
  return cands.length ? cands[Math.floor(rng() * cands.length)] : null;
}
function catNext(h) {
  const nx = fwdNbrs(h.node);
  return nx.length ? nx[Math.floor(rng() * nx.length)] : null;
}
function* roam(kind, steps) {
  const h = match.hazards[kind]; if (!h) return;
  hz[kind].visible = true;
  yield* sayWait(kind === 'dog' ? 'The Dog goes for a sniff' : 'The Cat prowls', '', C.ink, 0.8);
  const done = new Set();
  for (let s = 0; s < steps; s++) {
    const to = kind === 'dog' ? dogNext(h) : catNext(h);
    if (to === null || to === undefined) break;
    yield* hazardHop(kind, to, K.hazardHopTime);
    h.prev = h.node; h.node = to;
    for (const b of bunniesAt(to)) {
      if (done.has(b.id) || b.protect[kind]) continue;
      done.add(b.id);
      if (kind === 'dog') yield* dogHit(b); else yield* catHit(b);
    }
  }
  yield* wait(0.3);
}
function sweepTarget() { return leaderOf(players()); } // biggest bunny; ties: most change
function sweepSpan(center, len) {
  const back = Math.floor((len - 1) / 2), fwd = len - 1 - back;
  const list = [center];
  let a = center; for (let i = 0; i < back; i++) { a = prevOf(a); list.unshift(a); }
  let b = center; for (let i = 0; i < fwd; i++) { b = fwdNbrs(b)[0]; if (b === undefined) break; list.push(b); }
  return list.filter((id, i) => list.indexOf(id) === i);
}
/** Pick the Vacuum's next sweep (for next round, or this round when thisRound). */
function* vacuumWarn(thisRound) {
  const r = thisRound ? match.round : match.round + 1;
  const len = Math.max(1, Math.round(tune.vacuumSpan + (isSpring(r) ? tune.springCleaningBoost : 0)));
  const t = sweepTarget(); if (!t) return;
  const span = sweepSpan(t.node, len);
  match.hazards.vacuum.warn = span;
  art('warn', span); warnShown = span;
  logEvent({ type: 'hazard', kind: 'vacuumWarn', player: t.id, nodes: span.slice() });
  const q = posOf(t.node);
  camAt(q.x, q.z, K.chaseZoom);
  art('shake', FEEL.shakeWarn);
  spawn(notes([440, 660, 440, 660, 440, 660], 0.14, 'sawtooth', 0.22));
  yield* sayWait('The Vacuum is coming!', (thisRound ? 'This round' : 'Next round') + ' it sweeps around ' + t.name, C.warn, tune.messageTime * 1.6);
}
function* roar() { let i = 0; while (roaring) { snd(55 + (i++ % 4) * 7, 0.14, 'sawtooth', 0.25); yield* wait(0.1); } }
function* vacuumSweep() {
  const span = match.hazards.vacuum.warn.slice();
  const v = hz.vacuum;
  const first = posOf(span[0]), before = posOf(prevOf(span[0]));
  v.x = before.x; v.z = before.z; v.face = Math.atan2(first.x - before.x, first.z - before.z); v.visible = true;
  camAt(first.x, first.z, K.hazardZoom);
  roaring = true; spawn(roar());
  art('shake', 0.5);
  say('The Vacuum sweeps!', 'Run, little bunnies!', C.warn);
  const taken = new Set();
  for (const id of span) {
    yield* hazardHop('vacuum', id, K.vacuumHopTime);
    art('shake', FEEL.shakeSweepStep);
    for (const b of bunniesAt(id)) {
      if (taken.has(b.id)) continue;
      taken.add(b.id);
      if (b.protect.vacuum) {
        snd(1000, 0.1, 'triangle', 0.2);
        say(b.name + ' is taped down!', 'The sweep cannot take them', C.good);
        logEvent({ type: 'hazard', kind: 'vacuum', player: b.id, taped: true });
        continue;
      }
      const vb = vis[b.id];
      let sub, lostShiny = 0;
      if (b.shinys > 0) { b.shinys -= 1; lostShiny = 1; sub = 'Lost a Shiny, blown back to the start'; art('burst', vb.x, vb.z, 'shiny'); }
      else { const lost = Math.min(b.change, tune.vacuumLossChange); b.change -= lost; sub = 'Lost ' + lost + ' change, blown back to the start'; art('burst', vb.x, vb.z, 'change'); }
      art('shake', FEEL.shakeSweepHit);
      logEvent({ type: 'hazard', kind: 'vacuum', player: b.id, lostShiny, shinys: b.shinys, change: b.change });
      say(b.name + ' is sucked up!', sub, C.bad);
      b.node = G.board.start;
      spawn(fly(b, G.board.start, 1.1, 6, 3));
    }
  }
  const last = posOf(span[span.length - 1]), pre = span.length > 1 ? posOf(span[span.length - 2]) : before;
  const ex = { x: last.x + (last.x - pre.x), z: last.z + (last.z - pre.z) };
  let t = 0; const sx = v.x, sz = v.z;
  while (t < 0.5) { t += (yield) || FB_DT; const k = Math.min(1, t / 0.5); v.x = sx + (ex.x - sx) * k; v.z = sz + (ex.z - sz) * k; }
  roaring = false; v.visible = false;
  match.hazards.vacuum.warn = []; art('warn', []); warnShown = [];
  yield* allTasks();
  yield* wait(tune.messageTime * 0.5);
}
function* hazardPhase() {
  phase = 'hazards'; activeId = null;
  camAt(0, 0, K.hazardZoom);
  const spring = isSpring(match.round), boost = spring ? tune.springCleaningBoost : 0;
  snd(330, 0.2, 'triangle', 0.2);
  yield* sayWait('House hazards', spring ? 'Spring Cleaning: everything goes further' : '', C.gold, 1.0);
  if (hazardsAwake()) {
    yield* roam('dog', Math.round(tune.dogSteps + boost));
    camAt(0, 0, K.hazardZoom);
    yield* roam('cat', Math.round(tune.catSteps + boost));
  } else {
    yield* sayWait('The Dog and the Cat are napping', 'They wake up in round ' + tune.hazardStartRound, C.dim);
  }
  if (match.hazards.vacuum.warn.length) yield* vacuumSweep();
  camAt(0, 0, K.hazardZoom);
  if (match.round >= tune.vacuumStartRound - 1 && match.round < totalRounds()) yield* vacuumWarn(false);
  camAt(0, 0, K.hazardZoom);
  yield* allTasks();
}

// ==== The round ==============================================================================
function* roundScript() {
  phase = 'start';
  camAt(0, 0, K.hazardZoom);
  yield* wait(0.3);
  if (hazardsOn() && isSpring(match.round) && !match.hazards.springAnnounced) {
    match.hazards.springAnnounced = true;
    art('shake', FEEL.shakeWarn);
    spawn(notes([392, 523, 392, 523], 0.15, 'sawtooth', 0.2));
    yield* sayWait('Spring Cleaning!', 'The Dog, the Cat and the Vacuum go ' + tune.springCleaningBoost + ' further', C.warn, tune.messageTime * 1.6);
  }
  if (hazardsOn() && match.round >= tune.vacuumStartRound && !match.hazards.vacuum.warn.length) yield* vacuumWarn(true);
  for (const id of match.order) {
    const p = playerById(id);
    if (p) yield* turn(p);
  }
  activeId = null;
  if (hazardsOn()) yield* hazardPhase();
  yield* wait(0.2);
  phase = 'done';
  BoardGame.done = true;
}

// ==== Art sync (every update) ================================================================
function syncArt(dt) {
  const groups = {};
  players().forEach(p => { if (!vis[p.id].ctrl) (groups[p.node] = groups[p.node] || []).push(p); });
  Object.keys(groups).forEach(key => {
    const g = groups[key], q = posOf(Number(key)), R = K.crowdRadius * (g.length > 2 ? 1.25 : 1);
    g.forEach((p, i) => {
      const v = vis[p.id];
      let tx = q.x, tz = q.z;
      if (g.length > 1) { const a = (i / g.length) * Math.PI * 2 + Math.PI / 4; tx += Math.cos(a) * R; tz += Math.sin(a) * R; }
      const k = Math.min(1, dt * 10);
      v.x += (tx - v.x) * k; v.z += (tz - v.z) * k; v.y = 0;
      v.landT += dt;
      v.squash = v.landT < 0.5 ? -0.5 * Math.exp(-v.landT * 12) * Math.cos(v.landT * 30) : 0;
    });
  });
  players().forEach(p => {
    const v = vis[p.id];
    v.scale += (scaleOf(p) - v.scale) * Math.min(1, dt * 8);
    v.pop = Math.max(0, v.pop - dt * 1.5);
    art('bunny', p.id, {
      x: v.x, z: v.z, y: v.y, scale: v.scale * (1 + v.pop * Math.sin(Math.min(1, v.pop * 4) * Math.PI)),
      face: v.face, squash: v.squash, spin: v.spin, turn: activeId === p.id, visible: true, out: false,
    });
  });
  const on = hazardsOn();
  ['dog', 'cat', 'vacuum'].forEach(k => {
    const h = hz[k]; if (!h) return;
    h.boost = Math.max(0, h.boost - dt * 1.5);
    h.act = Math.max(0, h.act - dt * 2);
    let act = Math.min(1, Math.max(h.act, h.boost));
    if (k === 'vacuum' && h.visible) act = 0.7 + 0.3 * Math.sin(time * 40);
    art('hazard', k, { x: h.x, z: h.z, face: h.face, visible: on && h.visible, act });
  });
  if (match.shinyNode !== null && match.shinyNode !== undefined) {
    const q = posOf(match.shinyNode);
    art('shiny', { x: q.x, z: q.z, visible: shinyVis.visible });
  } else art('shiny', { visible: false });
  const a = activeId !== null ? vis[activeId] : null;
  if (die.visible && a) art('die', { visible: true, value: die.value, rolling: die.rolling, x: a.x, y: 2.0 * a.scale + 0.8, z: a.z });
  else art('die', { visible: false });
  const c = camFn ? camFn() : cam;
  art('camera', { x: c.x, z: c.z, zoom: cam.zoom });
}

// ==== HUD ====================================================================================
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function box(c, x, y, w, h, a) {
  if (typeof panel === 'function') { panel(x, y, w, h, a === undefined ? 0.82 : a); return; }
  c.fillStyle = 'rgba(38,26,18,' + (a === undefined ? 0.82 : a) + ')'; rr(c, x, y, w, h, 14); c.fill();
}
/** Outlined bold text; shrinks to fit maxW but never below 18px. */
function txt(c, s, x, y, size, color, align, maxW) {
  let sz = size;
  c.font = 'bold ' + sz + 'px ' + fontFam();
  if (maxW) while (sz > 18 && c.measureText(s).width > maxW) { sz -= 1; c.font = 'bold ' + sz + 'px ' + fontFam(); }
  c.textAlign = align || 'center'; c.textBaseline = 'middle';
  c.lineJoin = 'round'; c.lineWidth = Math.max(3, sz / 6); c.strokeStyle = 'rgba(20,12,8,0.9)';
  c.strokeText(s, x, y); c.fillStyle = color; c.fillText(s, x, y);
  return c.measureText(s).width;
}
function lum(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
}
function project(x, y, z) { const r = art('project', x, y, z); return r && r.visible !== false ? r : null; }
function drawSparkle(c, x, y, r, color) {
  c.beginPath();
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, rad = i % 2 ? r * 0.35 : r; c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  c.closePath(); c.fillStyle = color || C.gold; c.fill(); c.lineWidth = 2; c.strokeStyle = C.dark; c.stroke();
}
function drawItemIcon(c, item, x, y, r) {
  c.save(); c.translate(x, y);
  c.lineWidth = Math.max(2, r * 0.12); c.strokeStyle = C.dark;
  const col = item.color || '#ddd';
  const circ = (cx, cy, rad, fill) => { c.beginPath(); c.arc(cx, cy, rad, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); c.stroke(); };
  const sel = item.kind === 'counter' ? item.counters : item.kind;
  if (sel === 'sneeze') { // a puff cloud with spray
    circ(-r * 0.35, r * 0.1, r * 0.42, col); circ(r * 0.1, -r * 0.2, r * 0.5, col); circ(r * 0.35, r * 0.2, r * 0.36, col);
    [[0.85, -0.4], [0.95, 0.05], [0.8, 0.45]].forEach(d => circ(d[0] * r, d[1] * r, r * 0.1, '#9fd3ff'));
  } else if (sel === 'dice') { // a trail of crumbs
    [[-0.6, 0.45, 0.24], [-0.05, 0, 0.3], [0.55, -0.45, 0.26]].forEach(d => circ(d[0] * r, d[1] * r, d[2] * r, col));
  } else if (sel === 'dog') { // tennis ball with seams
    circ(0, 0, r * 0.8, col);
    c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(2, r * 0.1);
    c.beginPath(); c.arc(-r * 0.95, 0, r * 0.75, -0.9, 0.9); c.stroke();
    c.beginPath(); c.arc(r * 0.95, 0, r * 0.75, Math.PI - 0.9, Math.PI + 0.9); c.stroke();
  } else if (sel === 'cat') { // laser pointer, beam and dot
    c.rotate(-0.5);
    rr(c, -r * 0.9, -r * 0.18, r * 1.1, r * 0.36, r * 0.15); c.fillStyle = '#8b8f99'; c.fill(); c.stroke();
    c.strokeStyle = col; c.lineWidth = Math.max(2, r * 0.08);
    c.beginPath(); c.moveTo(r * 0.2, 0); c.lineTo(r * 0.75, 0); c.stroke();
    c.strokeStyle = C.dark; c.lineWidth = 2; circ(r * 0.8, 0, r * 0.16, col);
  } else if (sel === 'vacuum') { // tape roll
    rr(c, r * 0.1, r * 0.35, r * 0.85, r * 0.3, 4); c.fillStyle = col; c.fill(); c.stroke();
    circ(0, 0, r * 0.75, col); circ(0, 0, r * 0.35, '#6b4b2e');
  } else {
    rr(c, -r * 0.75, -r * 0.75, r * 1.5, r * 1.5, r * 0.3); c.fillStyle = col; c.fill(); c.stroke();
    c.restore(); txt(c, (item.name || '?').charAt(0), x, y, Math.max(18, r), C.dark); return;
  }
  c.restore();
}
function drawTag(c, p) {
  const v = vis[p.id];
  const s = project(v.x, FEEL.tagLift * v.scale + v.y, v.z);
  if (!s) return null;
  c.font = 'bold 18px ' + fontFam();
  const w = c.measureText(p.name).width + 20, h = 28, x = s.x - w / 2, y = s.y - h - 8;
  const active = activeId === p.id;
  c.beginPath(); c.moveTo(s.x - 7, y + h - 1); c.lineTo(s.x + 7, y + h - 1); c.lineTo(s.x, y + h + 7); c.closePath();
  c.fillStyle = p.color; c.fill();
  rr(c, x, y, w, h, 12); c.fillStyle = p.color; c.fill();
  c.lineWidth = active ? 4 : 2; c.strokeStyle = active ? '#ffffff' : C.dark; c.stroke();
  c.fillStyle = lum(p.color) > 0.6 ? C.dark : '#ffffff';
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(p.name, s.x, y + h / 2 + 1);
  return { x: s.x, y };
}
function drawDownArrow(c, x, y, size, color) {
  c.beginPath(); c.moveTo(x - size, y - size); c.lineTo(x + size, y - size); c.lineTo(x, y + size * 0.6); c.closePath();
  c.fillStyle = color; c.fill(); c.lineWidth = 3; c.strokeStyle = C.dark; c.stroke();
}
function promptText(p) {
  const k = p && p.keys;
  switch (phase) {
    case 'choose': {
      let s = keyName(k.act) + ': roll';
      if (p.items.length && !usedItem) s += SEP + keyName(k.up) + ': use item';
      return s;
    }
    case 'items': return pairName(k) + ': pick' + SEP + keyName(k.act) + ': use' + SEP + keyName(k.down) + ': back';
    case 'target': return pairName(k) + ': choose a rival' + SEP + keyName(k.act) + ': ' + (ui.target ? ui.target.item.name : 'use') + SEP + keyName(k.down) + ': back';
    case 'junction': {
      const j = ui.junction; if (!j) return '';
      const keys = [keyName(k.left), keyName(k.right)];
      return j.desc.map((d, i) => (keys[i] || '') + ': ' + d).join(SEP) + SEP + keyName(k.act) + ': go';
    }
    case 'buy': return keyName(k.act) + ': buy for ' + (ui.buy ? ui.buy.cost : tune.shinyCost) + SEP + keyName(k.down) + ': skip';
    default: return '';
  }
}
function drawPromptBar(c) {
  const y0 = 600, h = 120;
  box(c, 8, y0 + 6, 1264, h - 14, 0.86);
  if (phase === 'hazards' || phase === 'done' || phase === 'start' || activeId === null) {
    txt(c, phase === 'hazards' ? 'House hazards: the Dog, the Cat and the Vacuum' : 'Under the Couch', 640, y0 + 60, 26, C.ink, 'center', 1200);
    return;
  }
  const p = playerById(activeId); if (!p) return;
  c.beginPath(); c.arc(52, y0 + 60, 22, 0, Math.PI * 2); c.fillStyle = p.color; c.fill(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
  txt(c, p.name, 86, y0 + 46, 26, C.ink, 'left', 190);
  txt(c, playerLabel(p), 86, y0 + 78, 20, C.dim, 'left', 190);
  // held items on the right
  const n = p.items.length, slot = 118;
  for (let i = 0; i < n; i++) {
    const it = itemById(p.items[i]); if (!it) continue;
    const cx = 1272 - 16 - slot * (n - i) + slot / 2;
    drawItemIcon(c, it, cx, y0 + 44, 18);
    txt(c, it.name, cx, y0 + 84, 18, C.ink, 'center', slot - 8);
  }
  const left = 290, right = 1272 - 24 - slot * n, mid = (left + right) / 2;
  let s = p.human ? promptText(p) : '';
  if (!p.human || phase === 'think') s = p.name + ' is thinking';
  if (phase === 'roll') s = 'Rolling';
  if (phase === 'move') s = ui.steps + (ui.steps === 1 ? ' space to go' : ' spaces to go');
  if (phase === 'intro') s = p.human ? 'Get ready' : p.name + ' is up';
  if (phase === 'effect') s = '';
  if (s) {
    const w = txt(c, s, mid, y0 + 60, 26, '#ffffff', 'center', right - left);
    if (phase === 'think' || phase === 'roll') for (let i = 0; i < 3; i++) {
      const b = Math.sin(time * 8 - i * 0.8) * 4;
      c.beginPath(); c.arc(mid + w / 2 + 14 + i * 14, y0 + 66 + b, 4, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
    }
  }
}
function drawItemMenu(c, p) {
  const n = p.items.length; if (!n) return;
  const cw = Math.min(300, (1200 - 20 * (n - 1)) / n), ch = 150, total = n * cw + (n - 1) * 20;
  const x0 = 640 - total / 2, y0 = 435;
  box(c, x0 - 20, y0 - 50, total + 40, ch + 62, 0.86);
  txt(c, 'Use an item', 640, y0 - 24, 24, C.gold);
  for (let i = 0; i < n; i++) {
    const it = itemById(p.items[i]); if (!it) continue;
    const x = x0 + i * (cw + 20), sel = i === ui.menu.sel;
    rr(c, x, y0, cw, ch, 12); c.fillStyle = sel ? 'rgba(255,211,77,0.22)' : 'rgba(255,255,255,0.06)'; c.fill();
    c.lineWidth = sel ? 4 : 2; c.strokeStyle = sel ? C.gold : 'rgba(255,255,255,0.3)'; c.stroke();
    drawItemIcon(c, it, x + cw / 2, y0 + 40, 24);
    txt(c, it.name, x + cw / 2, y0 + 88, 24, sel ? C.gold : C.ink, 'center', cw - 16);
    txt(c, fmtDesc(it), x + cw / 2, y0 + 122, 18, C.dim, 'center', cw - 12);
  }
}
function drawJunction(c, p) {
  const j = ui.junction; if (!j) return;
  const k = p.keys || {}, keys = [keyName(k.left) || 'Left', keyName(k.right) || 'Right'];
  j.opts.forEach((id, i) => {
    const q = posOf(id), s = project(q.x, 0.3, q.z); if (!s) return;
    const sel = i === j.sel, bob = sel ? Math.sin(time * 6) * 5 : 0;
    drawDownArrow(c, s.x, s.y - 30 + bob, sel ? 20 : 14, sel ? C.gold : '#ffffff');
    if (p.human) txt(c, keys[i] || '', s.x, s.y - 70 + bob, sel ? 26 : 20, sel ? C.gold : C.ink);
  });
  box(c, 340, 430, 600, 120, 0.86);
  txt(c, 'Which way?', 640, 462, 28, C.gold);
  txt(c, j.desc.map((d, i) => (p.human ? keys[i] + ': ' : '') + d).join('   |   '), 640, 512, 22, C.ink, 'center', 570);
}
function drawBuy(c, p) {
  box(c, 400, 420, 480, 140, 0.88);
  drawSparkle(c, 470, 490, 34, C.gold);
  txt(c, 'Buy the Shiny Thing?', 680, 462, 30, C.gold, 'center', 380);
  txt(c, 'Costs ' + ui.buy.cost + SEP + 'you have ' + p.change, 680, 504, 22, C.ink, 'center', 380);
  txt(c, keyName(p.keys.act) + ': buy   ' + keyName(p.keys.down) + ': skip', 680, 536, 20, C.dim, 'center', 380);
}
function drawCentre(c, m, y) {
  const inT = Math.min(1, m.t / 0.15), out = Math.min(1, (m.dur - m.t) / 0.2);
  const s = 0.6 + 0.4 * (1 + 2.7 * Math.pow(inT - 1, 3) + 1.7 * Math.pow(inT - 1, 2)); // ease-out-back
  c.save(); c.globalAlpha = Math.max(0, Math.min(1, out)); c.translate(640, y); c.scale(s, s);
  c.font = 'bold 42px ' + fontFam();
  const w = Math.min(1180, Math.max(c.measureText(m.text).width, m.sub ? c.measureText(m.sub).width * 0.6 : 0) + 80);
  const h = m.sub ? 104 : 72;
  box(c, -w / 2, -h / 2, w, h, 0.86);
  txt(c, m.text, 0, m.sub ? -16 : 0, 42, m.color, 'center', w - 40);
  if (m.sub) txt(c, m.sub, 0, 28, 24, C.ink, 'center', w - 40);
  c.restore();
}

// ==== Public API =============================================================================
/**
 * BoardGame: the board phase of a round (ARCHITECTURE.md "BoardGame").
 * index.html calls setupMatch once, then startRound / update(dt) / drawHud(ctx) each round
 * until `done` is true.
 */
const BoardGame = {
  /** True once every bunny has taken its turn and the hazards have acted. */
  done: false,

  /**
   * Once per match: builds the board graph, places the Shiny (at least shinyMinMove spaces
   * from start), the Dog and the Cat, clears the Vacuum warning, and adds every bunny to Art.
   * @param {object} m the match object (ARCHITECTURE.md)
   */
  setupMatch(m) {
    match = m; buildGraph(m.board);
    if (builtBoard !== m.board) { art('buildBoard', m.board); builtBoard = m.board; }
    m.players.forEach(p => {
      p.items = p.items || []; p.protect = p.protect || {};
      art('addBunny', p.id, { color: p.color, hat: p.hat, eyes: p.eyes, name: p.name });
    });
    m.shinyNode = pickShinySpot(m.board.start);
    const far = m.board.nodes.filter(n => n.kind !== 'start' && n.id !== m.shinyNode && undDist(m.board.start, n.id) >= K.hazardSpawnGap).map(n => n.id);
    const pool = far.length ? far : m.board.nodes.filter(n => n.id !== m.board.start).map(n => n.id);
    const dogNode = pool[Math.floor(rng() * pool.length)];
    const catPool = pool.filter(id => id !== dogNode);
    const catNode = catPool.length ? catPool[Math.floor(rng() * catPool.length)] : dogNode;
    m.hazards = { dog: { node: dogNode, prev: null }, cat: { node: catNode, prev: null }, vacuum: { warn: [] }, springAnnounced: false };
    warnShown = null;
    resetVisuals();
    BoardGame.done = false;
  },

  /**
   * Starts this round's board phase: board mode, Sticky Tape/Tennis Ball/Laser Pointer
   * protections cleared, bunnies snapped back to their spaces, the round script begun.
   * @param {object} m the match object
   */
  startRound(m) {
    if (m !== match || !G || G.board !== m.board) { match = m; buildGraph(m.board); }
    if (!m.hazards || !m.hazards.vacuum) BoardGame.setupMatch(m);
    art('setMode', 'board');
    m.players.forEach(p => { p.protect = {}; p.items = p.items || []; });
    resetVisuals();
    art('warn', m.hazards.vacuum.warn || []); warnShown = m.hazards.vacuum.warn;
    tasks.length = 0; roaring = false;
    msg = null; banner = null; activeId = null; usedItem = false;
    ui.menu = ui.target = ui.junction = ui.buy = null; ui.steps = 0; ui.dice = [];
    BoardGame.done = false;
    script = roundScript();
  },

  /**
   * Advances the board phase by one fixed step and drives Art (poses, camera, die, Shiny,
   * hazards). Call every step while the board phase runs.
   * @param {number} dt the fixed step in seconds
   */
  update(dt) {
    if (!match || !G) return;
    time += dt;
    if (msg) { msg.t += dt; if (msg.t >= msg.dur) msg = null; }
    if (banner) { banner.t += dt; if (banner.t >= FEEL.bannerTime) banner = null; }
    if (script && script.next(dt).done) script = null;
    stepTasks(dt);
    syncArt(dt);
  },

  /**
   * Draws the board HUD below the scoreboard strip: name tags, step counter, choice UIs,
   * banners, centre messages and the bottom prompt bar (y 600..720).
   * @param {CanvasRenderingContext2D} c the HUD context (1280x720 logical)
   */
  drawHud(c) {
    if (!match || !G) return;
    c = c || (typeof ctx !== 'undefined' ? ctx : null); if (!c) return;
    c.save();
    const tags = {};
    players().forEach(p => { tags[p.id] = drawTag(c, p); });
    const p = activeId !== null ? playerById(activeId) : null;
    if (p && tags[p.id]) { // die result / steps left above the active bunny
      const t = tags[p.id];
      let s = '';
      if (phase === 'move' && ui.steps > 0) s = String(ui.steps);
      else if (phase === 'roll' && ui.dice.length) s = ui.dice.join(' + ') + (ui.dice.length > 1 ? ' = ' + ui.dice.reduce((a, b) => a + b, 0) : '');
      if (s) {
        c.font = 'bold 30px ' + fontFam();
        const w = Math.max(48, c.measureText(s).width + 24);
        rr(c, t.x - w / 2, t.y - 54, w, 44, 22); c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = 3; c.strokeStyle = C.dark; c.stroke();
        c.fillStyle = C.dark; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, t.x, t.y - 31);
      }
    }
    if (ui.target) { // the rival a targeted item will hit
      const id = ui.target.ids[ui.target.sel], t = tags[id];
      if (t) drawDownArrow(c, t.x, t.y - 16 + Math.sin(time * 6) * 5, 16, C.gold);
      const r = playerById(id);
      if (r) { box(c, 390, 450, 500, 90, 0.86); txt(c, ui.target.item.name + ' on ' + r.name + '?', 640, 480, 28, C.gold, 'center', 470); txt(c, fmtDesc(ui.target.item), 640, 516, 20, C.ink, 'center', 470); }
    }
    if (p && ui.junction) drawJunction(c, p);
    if (p && ui.menu && !ui.menu.hidden) drawItemMenu(c, p);
    if (p && ui.buy) drawBuy(c, p);
    if (phase === 'hazards') { // banner under the scoreboard strip
      box(c, 440, 96, 400, 56, 0.86);
      txt(c, isSpring(match.round) ? 'House hazards: Spring Cleaning' : 'House hazards', 640, 124, 28, C.warn, 'center', 380);
    } else if (banner) {
      const a = Math.min(1, (FEEL.bannerTime - banner.t) / 0.25), s = 0.7 + 0.3 * Math.min(1, banner.t / 0.12);
      c.save(); c.globalAlpha = Math.max(0, a); c.translate(640, 128); c.scale(s, s);
      box(c, -230, -34, 460, 68, 0.88);
      c.beginPath(); c.arc(-190, 0, 16, 0, Math.PI * 2); c.fillStyle = banner.color; c.fill(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
      txt(c, banner.text, 10, -8, 32, '#ffffff', 'center', 360);
      txt(c, banner.sub, 10, 20, 18, C.dim, 'center', 360);
      c.restore();
    }
    if (msg) drawCentre(c, msg, 232);
    drawPromptBar(c);
    c.restore();
  },
};

window.BoardGame = BoardGame;
})();
