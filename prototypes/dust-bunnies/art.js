// PROTOTYPE - NOT FOR PRODUCTION
// art.js -- the 3D world and every figure of Dust Bunnies, exposed as window.Art
// (contract: ARCHITECTURE.md, "Art"). A tiny-world macro view of the floor under a giant couch:
// big floorboards, the couch skirt and turned legs looming, giant lost things, a low golden
// sunbeam with dust motes, cooler shadowy corners.
// Rules kept here: animation reads only the t handed to Art.render(t), never the real clock;
// visual scatter uses a local seeded PRNG, never the gameplay rng(); unknown ids, unknown kinds
// and calls made before init / buildBoard are ignored, never thrown.
(function () {
  'use strict';
  const T = window.THREE;

  // ---------------------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------------------
  const PI = Math.PI, TAU = Math.PI * 2;
  const HUD_W = 1280, HUD_H = 720;
  const HUD_TOP = 0.12;              // top share of the screen kept clear for the HUD strip
  const BOARD_PITCH = 0.98;          // camera angle below horizontal on the board, radians (~56 deg)
  const CLOSE_PITCH_DROP = 0.16;     // how much flatter the camera gets when zoomed close
  const CAM_RATE = 4.2;              // camera easing rate (1 - exp(-rate * dt))
  const TRAUMA_DECAY = 1.3;          // camera trauma lost per second of visual time
  const FOV = 36;
  const ZOOM_POW = 1.3;               // camera distance = D1 / zoom^ZOOM_POW: 2.6 lands close on one bunny

  function prng(seed) { // mulberry32, local to the art: visual scatter only
    let s = seed | 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(v) {
    const s = String(v); let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  function rgb(hex) { // raw sRGB triple for the particle shader (no colour management there)
    const h = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
    return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
  }

  // No three.js: a silent stand-in so the game still runs its logic.
  if (!T) {
    const noop = () => {};
    window.Art = {
      init: noop, resize: noop, setMode: noop, buildBoard: noop, addBunny: noop, removeBunnies: noop,
      bunny: noop, hazard: noop, shiny: noop, warn: noop, die: noop, camera: noop, arena: noop,
      fluff: noop, shake: noop, burst: noop, render: noop,
      project: () => ({ x: 0, y: 0, visible: false }), figures: () => [],
    };
    return;
  }

  const UP = new T.Vector3(0, 1, 0);
  const ONE = new T.Vector3(1, 1, 1);
  const V = new T.Vector3(), V2 = new T.Vector3(), V3 = new T.Vector3();

  // ---------------------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------------------
  let renderer = null, scene = null, camera = null, cheap = false;
  let cssW = 1280, cssH = 720, pixelRatio = 1, aniso = 1;
  let mode = 'board';
  let lastT = null, visT = 0;
  let trauma = 0;
  const PSCALE = { value: 400 };     // particle size scale (buffer px per world unit at depth 1)

  const cam = {
    D1: 40,
    cur: { x: 0, z: 0, zoom: 1, yaw: 0, pitch: BOARD_PITCH },
    goal: { x: 0, z: 0, zoom: 1 },
    fig: null,                        // fixed figures-mode view
  };

  // groups
  let shared, houseSet, boardSet, arenaSet, figSet, liveSet;
  let floorMesh, overlayMesh, beamGroup, keyLight;
  // pending calls made before init
  let pendingBoard = null, pendingArena = null;
  const pendingLooks = new Map();

  // board
  let board = null;
  const nodeInfo = new Map();        // id -> {x, z, kind, top, r}
  const warnMeshes = new Map();      // id -> mesh
  let warnIds = new Set();
  let boardPieces = null;

  // live figures
  const bunnies = new Map();         // id -> bunny record
  const hazards = {};                // kind -> hazard record (live instances)
  const stores = { board: {}, title: {}, arena: {} }; // per-set hazard and shiny poses
  let shinyRec = null, dieRec = null;
  const diePose = { visible: false, value: 1, rolling: false, x: 0, y: 2.6, z: 0 };
  let dieStopAt = null;

  // arena
  let arenaSize = null, fluffMesh = null;
  const fluffMap = new Map();        // id -> {x, z, seed}

  // figures
  let figLabels = [], figUpdaters = [];

  // particles
  let addLayer = null, normLayer = null, moteLayer = null, motes = [];
  const fx = prng(9001);             // visual-only randomness for particle bursts
  let shinyEmit = 0, suckEmit = 0;

  // ---------------------------------------------------------------------------------------
  // Textures, all drawn in code
  // ---------------------------------------------------------------------------------------
  function canvasTex(w, h, draw, opts) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); draw(g, w, h);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = opts && opts.linear ? T.NoColorSpace : T.SRGBColorSpace;
    if (opts && opts.repeat) {
      tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(opts.repeat[0], opts.repeat[1]);
    }
    tex.anisotropy = aniso;
    return tex;
  }
  const texCache = new Map();
  function cachedTex(key, make) { if (!texCache.has(key)) texCache.set(key, make()); return texCache.get(key); }

  function radialTex(inner, outer) {
    return canvasTex(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, inner); gr.addColorStop(0.45, inner.replace(/[\d.]+\)$/, (m) => (parseFloat(m) * 0.5) + ')'));
      gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    });
  }
  const glowTex = () => cachedTex('glow', () => radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));
  const blobTex = () => cachedTex('blob', () => radialTex('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)'));

  function woodTex(S) { // four planks across (20 units), running along z, one end joint per plank
    return canvasTex(S, S, (g) => {
      const r = prng(77), planks = 4, pw = S / planks, seam = Math.max(2, S / 300);
      for (let p = 0; p < planks; p++) {
        const x0 = p * pw, joint = (0.2 + r() * 0.6) * S;
        for (const [y0, y1] of [[0, joint], [joint, S]]) {
          const hue = 25 + r() * 7, sat = 30 + r() * 12, lig = 33 + r() * 10;
          g.fillStyle = `hsl(${hue},${sat}%,${lig}%)`; g.fillRect(x0, y0, pw, y1 - y0);
          for (let i = 0; i < 40; i++) { // grain
            const gx = x0 + r() * pw, amp = 2 + r() * 7, ph = r() * 6, fr = 0.004 + r() * 0.01;
            g.strokeStyle = `hsla(${hue - 4},${sat + 6}%,${lig - 12 - r() * 12}%,${0.1 + r() * 0.22})`;
            g.lineWidth = 0.6 + r() * 1.8 * S / 1024; g.beginPath();
            for (let y = y0; y <= y1; y += 8) {
              const xx = gx + Math.sin(y * fr * 1024 / S + ph) * amp * S / 1024;
              if (y === y0) g.moveTo(xx, y); else g.lineTo(xx, y);
            }
            g.stroke();
          }
          if (r() < 0.55) { // a knot
            const kx = x0 + pw * (0.2 + r() * 0.6), ky = y0 + (y1 - y0) * (0.2 + r() * 0.6);
            for (let k = 6; k > 0; k--) {
              g.strokeStyle = `hsla(${hue - 8},60%,${lig - 18}%,0.3)`; g.lineWidth = 1.5 * S / 1024;
              g.beginPath(); g.ellipse(kx, ky, k * 2.4 * S / 1024, k * 6 * S / 1024, 0, 0, TAU); g.stroke();
            }
          }
          const sh = g.createLinearGradient(x0, 0, x0 + pw, 0);
          sh.addColorStop(0, 'rgba(0,0,0,0.25)'); sh.addColorStop(0.07, 'rgba(255,225,180,0.07)');
          sh.addColorStop(0.85, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.3)');
          g.fillStyle = sh; g.fillRect(x0, y0, pw, y1 - y0);
          g.fillStyle = 'rgba(26,14,7,0.9)'; g.fillRect(x0, y0, pw, seam);
        }
        g.fillStyle = 'rgba(22,12,6,0.97)'; g.fillRect(x0, 0, seam * 1.5, S);
        g.fillStyle = 'rgba(255,222,170,0.12)'; g.fillRect(x0 + seam * 1.5, 0, seam, S);
      }
    }, { repeat: [10, 10] });
  }

  function fabricTex(base, seed, w, h, stripes) { // woven upholstery, optional vertical pinstripe
    return canvasTex(w, h, (g) => {
      const r = prng(seed);
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < w * h / 30; i++) {
        const x = r() * w, y = r() * h, l = r() < 0.5;
        g.fillStyle = l ? `rgba(255,255,255,${r() * 0.07})` : `rgba(0,0,0,${r() * 0.12})`;
        if (r() < 0.5) g.fillRect(x, y, 3, 1); else g.fillRect(x, y, 1, 3);
      }
      if (stripes) for (let x = 0; x < w; x += stripes) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, 0, 2, h); }
    }, { repeat: [1, 1] });
  }

  // Space kinds: printed bottle caps (the start is a big gold coin).
  const KIND = {
    blue:  { base: '#2f78d8', ring: '#cfe3ff', mark: '#ffffff', side: '#2a66b8' },
    red:   { base: '#d8333a', ring: '#ffd0c8', mark: '#ffffff', side: '#b02a30' },
    item:  { base: '#32a24a', ring: '#d4f5b8', mark: '#fff6d8', side: '#2a8a3e' },
    event: { base: '#7a3cc6', ring: '#f2c94c', mark: '#f6cc48', side: '#5e2ea0' },
    blank: { base: '#9a9a9a', ring: '#e0e0e0', mark: '#ffffff', side: '#7a7a7a' },
  };
  function starPath(g, cx, cy, ro, ri, n, rot) {
    g.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = rot + i * PI / n, r = i % 2 ? ri : ro;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function capTopTex(kind) {
    const k = KIND[kind] || KIND.blank;
    return canvasTex(256, 256, (g, w) => {
      const c = w / 2;
      g.fillStyle = k.base; g.fillRect(0, 0, w, w);
      g.lineWidth = 9; g.strokeStyle = k.ring; g.beginPath(); g.arc(c, c, c * 0.8, 0, TAU); g.stroke();
      g.setLineDash([6, 10]); g.lineWidth = 4; g.beginPath(); g.arc(c, c, c * 0.68, 0, TAU); g.stroke(); g.setLineDash([]);
      g.fillStyle = k.mark;
      if (kind === 'blue') { roundRect(g, c - 16, c - 54, 32, 108, 10); g.fill(); roundRect(g, c - 54, c - 16, 108, 32, 10); g.fill(); }
      else if (kind === 'red') { roundRect(g, c - 56, c - 17, 112, 34, 11); g.fill(); }
      else if (kind === 'item') { // a little gift box
        g.fillRect(c - 46, c - 14, 92, 62); g.fillRect(c - 54, c - 34, 108, 24);
        g.fillStyle = k.base; g.fillRect(c - 9, c - 34, 18, 82);
        g.strokeStyle = k.mark; g.lineWidth = 10;
        g.beginPath(); g.ellipse(c - 20, c - 50, 20, 12, -0.4, 0, TAU); g.stroke();
        g.beginPath(); g.ellipse(c + 20, c - 50, 20, 12, 0.4, 0, TAU); g.stroke();
      } else if (kind === 'event') { starPath(g, c, c + 4, 62, 26, 5, -PI / 2); g.fill(); }
      const gr = g.createRadialGradient(c * 0.65, c * 0.6, 6, c, c, c);
      gr.addColorStop(0, 'rgba(255,255,255,0.3)'); gr.addColorStop(0.6, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.2)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
  }
  function coinFaceDraw(g, w, base, hi, lo, arrow) {
    const c = w / 2;
    const gr = g.createRadialGradient(c * 0.7, c * 0.6, 8, c, c, c);
    gr.addColorStop(0, hi); gr.addColorStop(1, base); g.fillStyle = gr; g.fillRect(0, 0, w, w);
    g.strokeStyle = lo; g.lineWidth = 10; g.beginPath(); g.arc(c, c, c * 0.88, 0, TAU); g.stroke();
    g.fillStyle = lo;
    for (let i = 0; i < 40; i++) { const a = i / 40 * TAU; g.beginPath(); g.arc(c + Math.cos(a) * c * 0.76, c + Math.sin(a) * c * 0.76, 3.2, 0, TAU); g.fill(); }
    if (arrow) { // a "go" chevron
      g.fillStyle = hi; g.strokeStyle = lo; g.lineWidth = 6;
      g.beginPath(); g.moveTo(c, c - 56); g.lineTo(c + 50, c + 4); g.lineTo(c + 20, c + 4); g.lineTo(c + 20, c + 52);
      g.lineTo(c - 20, c + 52); g.lineTo(c - 20, c + 4); g.lineTo(c - 50, c + 4); g.closePath(); g.fill(); g.stroke();
    } else { // a worn profile-ish relief
      g.strokeStyle = lo; g.lineWidth = 7; g.beginPath(); g.arc(c - 6, c - 8, 34, 0.3, 5.6); g.stroke();
      g.beginPath(); g.moveTo(c - 30, c + 40); g.quadraticCurveTo(c, c + 18, c + 34, c + 44); g.stroke();
    }
  }
  function stripeTex() {
    return cachedTex('stripes', () => canvasTex(256, 256, (g, w) => {
      g.fillStyle = '#16140f'; g.fillRect(0, 0, w, w);
      g.fillStyle = '#f5c518';
      for (let i = -w; i < w * 2; i += 44) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 22, 0); g.lineTo(i + 22 - w, w); g.lineTo(i - w, w); g.closePath(); g.fill(); }
    }));
  }

  // ---------------------------------------------------------------------------------------
  // Geometry helpers
  // ---------------------------------------------------------------------------------------
  const geoCache = new Map();
  function cachedGeo(key, make) { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); }

  // Merge geometries into one non-indexed geometry with position, normal, uv and colour.
  // parts: [{geo, matrix?, c0?, c1?}] -- c0 at the part's lowest local y, c1 at its highest.
  function mergeParts(parts) {
    let total = 0; const prepped = [];
    for (const part of parts) {
      let g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      const n = g.attributes.position.count;
      const p = g.attributes.position;
      let ymin = Infinity, ymax = -Infinity;
      for (let i = 0; i < n; i++) { const y = p.getY(i); if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
      const c0 = new T.Color(part.c0 || '#ffffff'), c1 = new T.Color(part.c1 || part.c0 || '#ffffff');
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const k = ymax > ymin ? (p.getY(i) - ymin) / (ymax - ymin) : 0;
        col[i * 3] = lerp(c0.r, c1.r, k); col[i * 3 + 1] = lerp(c0.g, c1.g, k); col[i * 3 + 2] = lerp(c0.b, c1.b, k);
      }
      if (part.matrix) g.applyMatrix4(part.matrix);
      prepped.push({ g, col, n }); total += n;
    }
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2), col = new Float32Array(total * 3);
    let o = 0;
    for (const { g, col: c, n } of prepped) {
      pos.set(g.attributes.position.array.subarray(0, n * 3), o * 3);
      nor.set(g.attributes.normal.array.subarray(0, n * 3), o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array.subarray(0, n * 2), o * 2);
      col.set(c, o * 3); o += n;
      g.dispose();
    }
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.BufferAttribute(pos, 3));
    out.setAttribute('normal', new T.BufferAttribute(nor, 3));
    out.setAttribute('uv', new T.BufferAttribute(uv, 2));
    out.setAttribute('color', new T.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  }
  const M4 = (x, y, z, rx, ry, rz, sx, sy, sz) => new T.Matrix4().compose(
    new T.Vector3(x || 0, y || 0, z || 0),
    new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)),
    new T.Vector3(sx == null ? 1 : sx, sy == null ? (sx == null ? 1 : sx) : sy, sz == null ? (sx == null ? 1 : sx) : sz));

  // A crown bottle cap: fluted skirt, flat printed top. Groups: 0 side, 1 top, 2 bottom.
  function crownCapGeo(R, H, flutes, seg) {
    const g = new T.CylinderGeometry(R, R * 1.05, H, seg, 1, false);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      if (r > R * 0.85) { const a = Math.atan2(z, x), k = 1 + 0.06 * Math.cos(flutes * a); p.setX(i, x * k); p.setZ(i, z * k); }
    }
    g.computeVertexNormals(); g.translate(0, H / 2, 0);
    return g;
  }

  // A fuzzy dust ball: a lumpy core plus many jittered tufts and fine wisps, merged.
  function fuzzGeo(seed, opt) {
    const r = prng(seed);
    const R0 = opt.r, parts = [];
    const core = new T.SphereGeometry(R0, opt.cheap ? 18 : 26, opt.cheap ? 12 : 18);
    const p = core.attributes.position, ph = [r() * 6, r() * 6, r() * 6];
    for (let i = 0; i < p.count; i++) {
      V.fromBufferAttribute(p, i); V2.copy(V).normalize();
      const k = 1 + 0.08 * Math.sin(V2.x * 3.1 + ph[0]) * Math.sin(V2.y * 2.7 + ph[1]) + 0.05 * Math.sin(V2.z * 4.3 + ph[2] + V2.x * 2);
      V.multiplyScalar(k); p.setXYZ(i, V.x, V.y, V.z);
    }
    core.computeVertexNormals();
    parts.push({ geo: core, c0: opt.base, c1: opt.tip });
    const face = opt.face ? [new T.Vector3(0.34, 0.28, 0.9).normalize(), new T.Vector3(-0.34, 0.28, 0.9).normalize()] : [];
    const addTufts = (n, rad0, rad1, len0, len1, c0, c1, under, tilt) => {
      for (let i = 0; i < n; i++) {
        const u = r() * 2 - 1, a = r() * TAU, s = Math.sqrt(1 - u * u);
        const d = new T.Vector3(s * Math.cos(a), u, s * Math.sin(a));
        if (d.y < -0.55 && r() < under) continue;
        if (face.some((f) => f.dot(d) > 0.93)) continue; // keep the eye spots clear
        const len = lerp(len0, len1, r()), rad = lerp(rad0, rad1, r());
        const cone = new T.ConeGeometry(rad, len, 5, 1, true); cone.translate(0, len / 2, 0);
        const dir = d.clone().add(new T.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(tilt)).normalize();
        const q = new T.Quaternion().setFromUnitVectors(UP, dir);
        const m = new T.Matrix4().compose(d.clone().multiplyScalar(R0 * (0.8 + r() * 0.12)), q, ONE);
        parts.push({ geo: cone, matrix: m, c0, c1 });
      }
    };
    addTufts(opt.tufts, 0.07 * R0 / 0.42, 0.12 * R0 / 0.42, 0.1 * R0 / 0.42, 0.2 * R0 / 0.42, opt.mid, opt.tip, 0.7, 1.3);
    addTufts(opt.wisps, 0.016 * R0 / 0.42, 0.026 * R0 / 0.42, 0.12 * R0 / 0.42, 0.22 * R0 / 0.42, opt.tip, opt.tip, 0.8, 1.6);
    return mergeParts(parts);
  }

  // ---------------------------------------------------------------------------------------
  // Materials
  // ---------------------------------------------------------------------------------------
  const matCache = new Map();
  function std(color, rough, metal, extra) {
    const key = 'std' + color + '|' + rough + '|' + metal + (extra ? JSON.stringify(Object.keys(extra)) : '');
    if (!extra && matCache.has(key)) return matCache.get(key);
    const m = new T.MeshStandardMaterial(Object.assign({ color, roughness: rough == null ? 0.7 : rough, metalness: metal || 0 }, extra || {}));
    if (!extra) matCache.set(key, m);
    return m;
  }
  function basic(color, extra) { return new T.MeshBasicMaterial(Object.assign({ color }, extra || {})); }
  function decalMat(map, color, opts) {
    return new T.MeshBasicMaterial(Object.assign({
      map, color: color == null ? 0xffffff : color, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }, opts || {}));
  }
  function mesh(geo, mat, x, y, z, parent) {
    const m = new T.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0);
    if (parent) parent.add(m);
    return m;
  }
  function shadows(obj, cast, receive) {
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
    return obj;
  }

  // ---------------------------------------------------------------------------------------
  // Particles: one shader for motes, sparkles, coins and puffs (shapes drawn in the shader)
  // ---------------------------------------------------------------------------------------
  const PVERT = `
    attribute float psize; attribute float palpha; attribute float pshape; attribute vec3 pcolor;
    uniform float uScale;
    varying float vA; varying float vS; varying vec3 vC;
    void main() {
      vA = palpha; vS = pshape; vC = pcolor;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max(1.0, psize * uScale / max(0.1, -mv.z));
    }`;
  const PFRAG = `
    varying float vA; varying float vS; varying vec3 vC;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0; float r = length(p); float a; vec3 c = vC;
      if (vS < 0.5) { a = 1.0 - smoothstep(0.0, 1.0, r); a *= a; }
      else if (vS < 1.5) {
        float s = max(exp(-abs(p.x) * 10.0) * exp(-abs(p.y) * 2.4), exp(-abs(p.y) * 10.0) * exp(-abs(p.x) * 2.4));
        a = s + (1.0 - smoothstep(0.0, 0.45, r)) * 0.7;
      } else {
        a = 1.0 - smoothstep(0.82, 1.0, r);
        c = vC * (0.7 + 0.45 * (1.0 - smoothstep(0.45, 0.8, r))) * (0.8 + 0.4 * step(p.y, -0.2 + p.x * 0.3));
      }
      a *= vA;
      if (a < 0.004) discard;
      gl_FragColor = vec4(c, a);
    }`;
  function makeLayer(cap, additive, order) {
    const geo = new T.BufferGeometry();
    const L = {
      cap, list: [], geo,
      pos: new Float32Array(cap * 3), col: new Float32Array(cap * 3),
      size: new Float32Array(cap), alpha: new Float32Array(cap), shape: new Float32Array(cap),
    };
    const add = (name, arr, n) => geo.setAttribute(name, new T.BufferAttribute(arr, n).setUsage(T.DynamicDrawUsage));
    add('position', L.pos, 3); add('pcolor', L.col, 3); add('psize', L.size, 1); add('palpha', L.alpha, 1); add('pshape', L.shape, 1);
    geo.setDrawRange(0, 0);
    const mat = new T.ShaderMaterial({
      uniforms: { uScale: PSCALE }, vertexShader: PVERT, fragmentShader: PFRAG,
      transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    L.points = new T.Points(geo, mat); L.points.frustumCulled = false; L.points.renderOrder = order || 5;
    return L;
  }
  function flushLayer(L, n) {
    L.geo.setDrawRange(0, n);
    for (const k of ['position', 'pcolor', 'psize', 'palpha', 'pshape']) L.geo.attributes[k].needsUpdate = true;
  }
  function spawn(L, p) {
    if (!L) return;
    if (L.list.length >= L.cap) L.list.shift();
    p.age = 0; L.list.push(p);
  }
  function stepLayer(L, dt) {
    let n = 0;
    for (let i = L.list.length - 1; i >= 0; i--) {
      const p = L.list[i]; p.age += dt;
      if (p.age >= p.life) { L.list.splice(i, 1); continue; }
    }
    for (const p of L.list) {
      if (p.target) { // drawn in toward a point (the vacuum's mouth)
        V.set(p.target.x - p.x, p.target.y - p.y, p.target.z - p.z);
        const d = Math.max(0.2, V.length()); V.multiplyScalar(p.pull / d);
        p.vx = lerp(p.vx, V.x, 1 - Math.exp(-6 * dt)); p.vy = lerp(p.vy, V.y, 1 - Math.exp(-6 * dt)); p.vz = lerp(p.vz, V.z, 1 - Math.exp(-6 * dt));
        if (d < 0.5) p.age = p.life;
      }
      p.vy -= (p.g || 0) * dt;
      const dr = Math.exp(-(p.drag || 0) * dt); p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.04 && p.vy < 0) { p.y = 0.04; p.vy = -p.vy * (p.bounce || 0); p.vx *= 0.6; p.vz *= 0.6; }
      const k = p.age / p.life;
      L.pos[n * 3] = p.x; L.pos[n * 3 + 1] = p.y; L.pos[n * 3 + 2] = p.z;
      L.col[n * 3] = p.c[0]; L.col[n * 3 + 1] = p.c[1]; L.col[n * 3 + 2] = p.c[2];
      L.size[n] = p.size * (1 + (p.grow || 0) * k);
      L.alpha[n] = p.a * Math.min(1, p.age / 0.06 + 0.2) * Math.pow(1 - k, p.fade || 1.3) * (p.twinkle ? 0.6 + 0.4 * Math.sin(p.age * 30 + p.ph) : 1);
      L.shape[n] = p.shape || 0;
      n++;
    }
    flushLayer(L, n);
  }

  // ---------------------------------------------------------------------------------------
  // The shared base: floor, cool corners, lights, the sunbeam and its motes
  // ---------------------------------------------------------------------------------------
  const SUN = new T.Vector3(0.52, 0.56, 0.64).normalize(); // toward the sun: low, from the front right
  function buildShared() {
    shared = new T.Group(); scene.add(shared);
    const wood = woodTex(cheap ? 512 : 1024);
    floorMesh = mesh(new T.PlaneGeometry(200, 200), std('#ffffff', 0.5, 0, { map: wood }), 0, 0, 0, shared);
    floorMesh.rotation.x = -PI / 2; floorMesh.receiveShadow = true;

    // Cool, darker corners: a big transparent vignette laid just above the floor.
    const vig = canvasTex(256, 256, (g, w) => {
      const gr = g.createRadialGradient(w * 0.56, w * 0.55, w * 0.1, w * 0.5, w * 0.5, w * 0.52);
      gr.addColorStop(0, 'rgba(12,18,40,0)'); gr.addColorStop(0.45, 'rgba(12,18,40,0.38)'); gr.addColorStop(1, 'rgba(8,10,24,0.9)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
    overlayMesh = mesh(new T.PlaneGeometry(96, 64), decalMat(vig), 0, 0.01, 0, shared);
    overlayMesh.rotation.x = -PI / 2; overlayMesh.renderOrder = -2;
    const outer = mesh(new T.PlaneGeometry(400, 400), decalMat(null, 0x080a18, { opacity: 0.86 }), 0, 0.009, 0, shared);
    outer.rotation.x = -PI / 2; outer.renderOrder = -3;
    // punch the vignette's hole: the outer plane only shows past the vignette's edge
    outer.geometry = new T.ShapeGeometry((() => {
      const s = new T.Shape(); s.moveTo(-200, -200); s.lineTo(200, -200); s.lineTo(200, 200); s.lineTo(-200, 200); s.lineTo(-200, -200);
      const h = new T.Path(); h.moveTo(-48, -32); h.lineTo(-48, 32); h.lineTo(48, 32); h.lineTo(48, -32); h.lineTo(-48, -32);
      s.holes.push(h); return s;
    })());

    // Lights: warm sky fill, low golden key from the gap, a cool counter-fill for the corners.
    shared.add(new T.HemisphereLight(0xffe6cc, 0x3a2c26, 0.75));
    keyLight = new T.DirectionalLight(0xffc88a, 1.9);
    keyLight.position.copy(SUN).multiplyScalar(40); keyLight.target.position.set(0, 0, 0);
    shared.add(keyLight, keyLight.target);
    if (!cheap) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      const sc = keyLight.shadow.camera; sc.left = -27; sc.right = 27; sc.top = 22; sc.bottom = -22; sc.near = 5; sc.far = 90;
      keyLight.shadow.bias = -0.0006; keyLight.shadow.normalBias = 0.03;
    }
    const cool = new T.DirectionalLight(0x86a4ea, 0.55); cool.position.set(-14, 10, -12); shared.add(cool);

    // The sunbeam: a soft warm footprint on the floor and a faint shaft rising toward the gap.
    beamGroup = new T.Group(); shared.add(beamGroup);
    const travel = new T.Vector3(-SUN.x, 0, -SUN.z).normalize();
    const across = new T.Vector3(-travel.z, 0, travel.x);
    const patchTex = canvasTex(128, 256, (g, w, h) => {
      const gx = g.createLinearGradient(0, 0, w, 0);
      gx.addColorStop(0, 'rgba(255,255,255,0)'); gx.addColorStop(0.22, 'rgba(255,255,255,1)');
      gx.addColorStop(0.78, 'rgba(255,255,255,1)'); gx.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gx; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';
      const gy = g.createLinearGradient(0, 0, 0, h);
      gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.3, 'rgba(0,0,0,0.75)'); gy.addColorStop(0.92, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gy; g.fillRect(0, 0, w, h);
    });
    const BEAM_C = new T.Vector3(4, 0, 2), BEAM_W = 13, BEAM_L = 40;
    const patch = mesh(new T.PlaneGeometry(BEAM_W, BEAM_L), decalMat(patchTex, 0xffb050, { blending: T.AdditiveBlending, opacity: 0.42 }), 0, 0.02, 0, beamGroup);
    patch.rotation.x = -PI / 2; patch.renderOrder = -1;
    const holder = new T.Group(); holder.add(patch); beamGroup.add(holder);
    holder.position.copy(BEAM_C); holder.rotation.y = Math.atan2(travel.x, travel.z) + PI;
    // shaft: side walls of the prism from the footprint up along SUN
    const H = 16, a0 = V.copy(BEAM_C).addScaledVector(across, -BEAM_W * 0.32).clone(), a1 = V2.copy(BEAM_C).addScaledVector(across, BEAM_W * 0.32).clone();
    const shaftTex = canvasTex(64, 128, (g, w, h) => {
      const gy = g.createLinearGradient(0, h, 0, 0);
      gy.addColorStop(0, 'rgba(255,255,255,0.0)'); gy.addColorStop(0.12, 'rgba(255,255,255,0.9)'); gy.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gy; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';
      const gx = g.createLinearGradient(0, 0, w, 0);
      gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(0.5, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gx; g.fillRect(0, 0, w, h);
    });
    for (let i = 0; i < 4; i++) {
      const s = (i - 1.5) / 1.5, base = new T.Vector3().lerpVectors(a0, a1, 0.5 + s * 0.5).addScaledVector(travel, (i % 2 ? -6 : 4));
      const top = base.clone().addScaledVector(SUN, H);
      const half = 2.2 + (i % 2) * 1.2;
      const g = new T.BufferGeometry();
      const pts = [base.clone().addScaledVector(across, -half), base.clone().addScaledVector(across, half), top.clone().addScaledVector(across, half), top.clone().addScaledVector(across, -half)];
      g.setAttribute('position', new T.Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
      g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const m = mesh(g, decalMat(shaftTex, 0xffc074, { blending: T.AdditiveBlending, opacity: 0.075, side: T.DoubleSide, polygonOffset: false }), 0, 0, 0, beamGroup);
      m.renderOrder = 6;
    }

    // Dust motes: mostly floating in the beam, a few drifting in the shade.
    const r = prng(4242), count = cheap ? 110 : 220;
    moteLayer = makeLayer(count, true, 7); shared.add(moteLayer.points);
    for (let i = 0; i < count; i++) {
      const inBeam = r() < 0.78;
      const p = inBeam
        ? new T.Vector3().copy(BEAM_C).addScaledVector(travel, (r() - 0.5) * BEAM_L * 0.7).addScaledVector(across, (r() - 0.5) * BEAM_W * 0.6).addScaledVector(SUN, 0.4 + r() * 11)
        : new T.Vector3((r() - 0.5) * 40, 0.3 + r() * 5, (r() - 0.5) * 26);
      motes.push({ p, ph: r() * TAU, f: 0.15 + r() * 0.3, amp: 0.3 + r() * 0.7, rise: 0.05 + r() * 0.12, size: (inBeam ? 0.08 : 0.06) + r() * 0.1, a: inBeam ? 0.55 + r() * 0.45 : 0.18 + r() * 0.2 });
    }

    // Particle layers for bursts.
    addLayer = makeLayer(600, true, 8); shared.add(addLayer.points);
    normLayer = makeLayer(400, false, 4); shared.add(normLayer.points);
  }
  function updateMotes(t) {
    const L = moteLayer; if (!L) return;
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const y = m.p.y + ((t * m.rise + m.ph) % 1.2) - 0.6;
      L.pos[i * 3] = m.p.x + Math.sin(t * m.f + m.ph) * m.amp + Math.sin(t * m.f * 2.3 + m.ph * 3) * 0.15;
      L.pos[i * 3 + 1] = Math.max(0.15, y + Math.sin(t * m.f * 1.7 + m.ph) * 0.3);
      L.pos[i * 3 + 2] = m.p.z + Math.cos(t * m.f * 0.8 + m.ph) * m.amp;
      L.col[i * 3] = 1; L.col[i * 3 + 1] = 0.9; L.col[i * 3 + 2] = 0.72;
      L.size[i] = m.size;
      L.alpha[i] = m.a * (0.55 + 0.45 * Math.sin(t * 1.3 + m.ph * 5));
      L.shape[i] = 0;
    }
    flushLayer(L, motes.length);
  }

  // ---------------------------------------------------------------------------------------
  // The house: couch skirt, ball fringe, turned legs, darkness underneath
  // ---------------------------------------------------------------------------------------
  function legGeo() {
    return cachedGeo('leg', () => {
      const prof = [[0, 0], [0.92, 0], [1.05, 0.22], [1.0, 0.5], [0.72, 0.72], [0.62, 1.15], [0.8, 1.55], [0.62, 1.95], [0.5, 3.0],
        [0.56, 4.3], [0.78, 4.85], [0.6, 5.3], [0.56, 6.3], [0.92, 6.65], [0.92, 9.0], [0, 9.0]];
      return new T.LatheGeometry(prof.map(([x, y]) => new T.Vector2(x, y)), cheap ? 14 : 24);
    });
  }
  function buildHouse() {
    houseSet = new T.Group(); scene.add(houseSet);
    const velvet = fabricTex('#2f5b58', 31, 256, 128, 16);
    velvet.repeat.set(18, 1);
    const SK_Z = -12.9, SK_BOTTOM = 3.5, SK_TOP = 8.6;
    // pleated skirt
    const sg = new T.PlaneGeometry(90, SK_TOP - SK_BOTTOM, cheap ? 180 : 360, 2);
    const sp = sg.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i), y = sp.getY(i), low = 1 - (y + (SK_TOP - SK_BOTTOM) / 2) / (SK_TOP - SK_BOTTOM);
      sp.setZ(i, Math.sin(x * 1.9) * (0.12 + 0.2 * low) + low * 0.35);
    }
    sg.computeVertexNormals();
    const skirt = mesh(sg, std('#ffffff', 0.92, 0, { map: velvet }), 0, (SK_TOP + SK_BOTTOM) / 2, SK_Z, houseSet);
    skirt.castShadow = true; skirt.receiveShadow = true;
    // the couch front above it, piping along the seam
    const front = mesh(new T.BoxGeometry(90, 12, 8), std('#ffffff', 0.9, 0, { map: fabricTex('#3a6b67', 32, 256, 128, 0) }), 0, SK_TOP + 6, SK_Z - 4.2, houseSet);
    front.receiveShadow = true;
    const pipe = mesh(new T.CylinderGeometry(0.32, 0.32, 90, 10), std('#22423f', 0.8), 0, SK_TOP, SK_Z + 0.1, houseSet);
    pipe.rotation.z = PI / 2;
    // ball fringe along the hem: little pompoms on threads
    const n = 100, balls = new T.InstancedMesh(new T.SphereGeometry(0.24, 10, 8), std('#c99a4a', 1), n);
    const threads = new T.InstancedMesh(new T.CylinderGeometry(0.03, 0.03, 0.5, 4), std('#b08848', 1), n);
    const r = prng(55), m = new T.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = -45 + i * 0.9 + 0.45, sway = (r() - 0.5) * 0.12, zz = SK_Z + 0.35 + Math.sin(x * 1.9) * 0.32;
      m.compose(new T.Vector3(x + sway, SK_BOTTOM - 0.55, zz), new T.Quaternion(), new T.Vector3(1, 1.1, 1)); balls.setMatrixAt(i, m);
      m.compose(new T.Vector3(x, SK_BOTTOM - 0.22, zz), new T.Quaternion(), ONE); threads.setMatrixAt(i, m);
    }
    balls.castShadow = true; houseSet.add(balls, threads);
    // the deep dark under the couch, behind the hem
    const dark = mesh(new T.PlaneGeometry(90, SK_BOTTOM + 0.2), basic(0x07060a), 0, (SK_BOTTOM + 0.2) / 2, SK_Z - 2.5, houseSet);
    const darkFloor = mesh(new T.PlaneGeometry(90, 3), basic(0x0b0908, { transparent: true, opacity: 0.85 }), 0, 0.012, SK_Z - 1.0, houseSet);
    darkFloor.rotation.x = -PI / 2; darkFloor.renderOrder = -1;
    // turned walnut legs: back pair under the hem, front pair looming near the camera
    const walnut = std('#5b3521', 0.42, 0, {});
    for (const [x, z] of [[-19.5, SK_Z - 1.2], [19.5, SK_Z - 1.2], [-20.5, 13.5], [20.5, 13.5]]) {
      const leg = mesh(legGeo(), walnut, x, 0, z, houseSet); leg.castShadow = true; leg.receiveShadow = true;
      const pad = mesh(new T.CylinderGeometry(0.95, 0.95, 0.08, 20), std('#d9cfbd', 0.95), x, 0.04, z, houseSet);
      pad.receiveShadow = true;
    }
  }

  // ---------------------------------------------------------------------------------------
  // Giant lost things (set dressing between the paths)
  // ---------------------------------------------------------------------------------------
  function makeCrayon(color) {
    const g = new T.Group();
    const wrapTex = canvasTex(256, 64, (c, w, h) => {
      c.fillStyle = color; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,0.85)'; c.fillRect(30, 0, 196, h);
      c.fillStyle = color; c.fillRect(40, 0, 6, h); c.fillRect(210, 0, 6, h);
      c.strokeStyle = color; c.lineWidth = 5; c.beginPath();
      for (let x = 60; x <= 196; x += 14) { c.lineTo(x, (x / 14) % 2 ? 18 : 46); } c.stroke();
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(110, 26, 40, 12);
    });
    const L = 6.2, R = 0.5;
    const body = mesh(new T.CylinderGeometry(R, R, L, 18), [std('#ffffff', 0.7, 0, { map: wrapTex }), std(color, 0.55), std(color, 0.55)], 0, 0, 0, g);
    body.rotation.z = PI / 2;
    const tip = mesh(new T.CylinderGeometry(0.16, R, 1.0, 18), std(color, 0.45), L / 2 + 0.5, 0, 0, g); tip.rotation.z = -PI / 2;
    g.position.y = R;
    return { g, circles: [[-2.6, 0, 0.6], [-1.3, 0, 0.6], [0, 0, 0.6], [1.3, 0, 0.6], [2.6, 0, 0.6], [3.6, 0, 0.4]] };
  }
  function makeCoin(color, hi, lo, R, arrow) {
    const face = canvasTex(256, 256, (g, w) => coinFaceDraw(g, w, color, hi, lo, arrow));
    const edge = canvasTex(128, 16, (g, w, h) => { g.fillStyle = color; g.fillRect(0, 0, w, h); g.fillStyle = lo; for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 2, h); }, { repeat: [6, 1] });
    const bump = canvasTex(256, 256, (g, w) => coinFaceDraw(g, w, '#808080', '#a0a0a0', '#ffffff', arrow), { linear: true });
    const top = std('#ffffff', 0.32, 1, { map: face, bumpMap: bump, bumpScale: 1.6 });
    return new T.Mesh(new T.CylinderGeometry(R, R, 0.2, 48).translate(0, 0.1, 0), [std('#ffffff', 0.35, 1, { map: edge }), top, top]);
  }
  function makePopcorn(seed) {
    const r = prng(seed), parts = [];
    for (let i = 0; i < 9; i++) {
      const s = new T.SphereGeometry(0.42 + r() * 0.25, 12, 9);
      const d = new T.Vector3(r() - 0.5, (r() - 0.3) * 0.8, r() - 0.5).normalize().multiplyScalar(0.45 + r() * 0.2);
      parts.push({ geo: s, matrix: M4(d.x, d.y + 0.75, d.z, r(), r(), r(), 1, 0.8 + r() * 0.3, 1), c0: '#e8d6a8', c1: '#fff6e0' });
    }
    for (let i = 0; i < 2; i++) parts.push({ geo: new T.SphereGeometry(0.28, 8, 6), matrix: M4((r() - 0.5) * 0.6, 0.3, (r() - 0.5) * 0.6, 0, 0, 0, 1.2, 0.5, 0.9), c0: '#7a3d12', c1: '#c07a30' });
    const m = new T.Mesh(mergeParts(parts), std('#ffffff', 0.85, 0, { vertexColors: true }));
    return m;
  }
  function makeButton(color, R, holes) {
    const top = canvasTex(256, 256, (g, w) => {
      const c = w / 2; g.fillStyle = color; g.fillRect(0, 0, w, w);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 12; g.beginPath(); g.arc(c, c, c * 0.84, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 8; g.beginPath(); g.arc(c, c, c * 0.7, 0, TAU); g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.beginPath(); g.arc(c, c, c * 0.66, 0, TAU); g.fill();
      if (holes) {
        g.strokeStyle = 'rgba(236,226,200,0.95)'; g.lineWidth = 10;
        g.beginPath(); g.moveTo(c - 26, c - 26); g.lineTo(c + 26, c + 26); g.moveTo(c + 26, c - 26); g.lineTo(c - 26, c + 26); g.stroke();
        g.fillStyle = '#0d0907';
        for (const [x, y] of [[-26, -26], [26, -26], [-26, 26], [26, 26]]) { g.beginPath(); g.arc(c + x, c + y, 15, 0, TAU); g.fill(); }
      }
    });
    const side = std(color, 0.4);
    return new T.Mesh(new T.CylinderGeometry(R, R * 0.96, R * 0.24, 36).translate(0, R * 0.12, 0), [side, std('#ffffff', 0.38, 0, { map: top }), side]);
  }
  function makeHairTie() {
    const g = new T.TorusGeometry(1.35, 0.17, 10, 64);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)); p.setZ(i, p.getZ(i) + Math.sin(a * 3) * 0.06); }
    g.computeVertexNormals();
    const tie = new T.Group();
    const m = mesh(g, std('#5a2e5e', 0.75), 0, 0.17, 0, tie); m.rotation.x = PI / 2;
    const clasp = mesh(new T.CylinderGeometry(0.22, 0.22, 0.5, 12), std('#d8c27a', 0.3, 1), 1.35, 0.17, 0, tie); clasp.rotation.x = PI / 2;
    return tie;
  }
  function makeStrand(points) {
    const curve = new T.CatmullRomCurve3(points.map(([x, z], i) => new T.Vector3(x, 0.05 + (i % 2) * 0.04, z)));
    return new T.Mesh(new T.TubeGeometry(curve, 80, 0.045, 5, false), std('#3b2518', 0.6));
  }
  function lintGeo() { return cachedGeo('lint', () => fuzzGeo(321, { r: 0.42, tufts: 70, wisps: 40, base: '#8a8178', mid: '#a59c90', tip: '#e4dccf', cheap })); }

  function buildLostThings(parent) {
    const all = [];
    const place = (item, x, z, rot) => all.push({ item, x, z, rot });
    // order matters: earlier items win their spot
    place(makeCrayon('#3f74c9'), -7.6, -1.6, 0.62);
    place(makeCoin('#b8693a', '#e9a679', '#6e3518', 1.2, false), -4.6, 4.3, 0);
    place(makeButton('#2f8f88', 1.0, true), -11.2, 4.2, 0.4);
    place(makePopcorn(17), 8.8, -3.6, 0.3);
    place(makeHairTie(), 5.6, 3.8, 0.8);
    place(makeCrayon('#d9472f'), 9.6, 3.6, -1.95);
    place(makeButton('#e8c44a', 0.75, true), 4.4, -4.8, 0);
    place(makeStrand([[-12.2, -6.2], [-9.5, -4.6], [-6.5, -6.0], [-3.6, -4.4], [-2.6, -2.0]]), 0, 0, 0);
    const lint = lintGeo(), lintMat = std('#ffffff', 1, 0, { vertexColors: true });
    for (const [x, z, s] of [[-10.6, 0.2, 1.0], [-3.4, -5.6, 0.7], [11.8, -0.2, 0.8], [3.2, 0.4, 0.6], [12.0, 6.4, 0.65], [-12.8, -6.6, 0.55]]) {
      const l = new T.Mesh(lint, lintMat); l.scale.setScalar(s); l.position.y = 0.3 * s; place(l, x, z, x);
    }
    const circlesOf = (o) => (o.item.circles ? o.item.circles : [[0, 0, o.r || 1.4]]);
    for (const o of all) {
      const obj = o.item.g || o.item;
      // skip anything that would sit on a space or a path
      let clear = true;
      const cs = Math.cos(o.rot), sn = Math.sin(o.rot);
      for (const [cx, cz, cr] of circlesOf(o)) {
        const wx = o.x + cx * cs + cz * sn, wz = o.z - cx * sn + cz * cs;
        for (const n of nodeInfo.values()) if (Math.hypot(n.x - wx, n.z - wz) < cr + n.r + 0.4) clear = false;
      }
      if (!clear) continue;
      obj.position.x = o.x; obj.position.z = o.z; obj.rotation.y = o.rot;
      shadows(obj, true, true); parent.add(obj);
    }
  }

  // ---------------------------------------------------------------------------------------
  // The board: spaces (bottle caps, a coin for the start), crumb paths, hazard stripes
  // ---------------------------------------------------------------------------------------
  const CAP_R = 0.8, CAP_H = 0.2, COIN_R = 1.1, COIN_H = 0.2;
  function spaceMaterials(kind) {
    return cachedTex('capmats-' + kind, () => {
      const k = KIND[kind] || KIND.blank;
      const top = capTopTex(kind); top.center.set(0.5, 0.5); top.rotation = PI / 2;
      const side = std(k.side, 0.35, 0.65, {});
      return [side, std('#ffffff', 0.45, 0.15, { map: top }), side];
    });
  }
  function makeSpace(kind) { // a single space mesh (figures mode)
    if (kind === 'start') return makeCoin('#e2b443', '#ffe59a', '#8c6418', COIN_R, true);
    return new T.Mesh(cachedGeo('cap', () => crownCapGeo(CAP_R, CAP_H, 21, 48)), spaceMaterials(kind));
  }
  function buildBoardImpl(b) {
    if (!scene) { pendingBoard = b; return; }
    if (boardPieces) { boardSet.remove(boardPieces); }
    boardPieces = new T.Group(); boardSet.add(boardPieces);
    nodeInfo.clear(); warnMeshes.clear();
    board = b;
    const nodes = (b && Array.isArray(b.nodes)) ? b.nodes : [];
    const byKind = {};
    for (const n of nodes) {
      if (!n || n.id == null || !isFinite(n.x) || !isFinite(n.z)) continue;
      const kind = n.kind === 'start' ? 'start' : (KIND[n.kind] ? n.kind : 'blank');
      nodeInfo.set(n.id, { x: n.x, z: n.z, kind, top: kind === 'start' ? COIN_H : CAP_H, r: kind === 'start' ? COIN_R : CAP_R, next: Array.isArray(n.next) ? n.next : [] });
      (byKind[kind] = byKind[kind] || []).push(n.id);
    }
    const r = prng(606), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler();
    for (const kind of Object.keys(byKind)) {
      const ids = byKind[kind];
      if (kind === 'start') {
        for (const id of ids) { const c = makeCoin('#e2b443', '#ffe59a', '#8c6418', COIN_R, true); const n = nodeInfo.get(id); c.position.set(n.x, 0, n.z); shadows(c, true, true); boardPieces.add(c); }
        continue;
      }
      const im = new T.InstancedMesh(cachedGeo('cap', () => crownCapGeo(CAP_R, CAP_H, 21, 48)), spaceMaterials(kind), ids.length);
      ids.forEach((id, i) => {
        const n = nodeInfo.get(id);
        e.set((r() - 0.5) * 0.03, (r() - 0.5) * 0.5, (r() - 0.5) * 0.03); q.setFromEuler(e);
        m.compose(new T.Vector3(n.x, 0, n.z), q, ONE); im.setMatrixAt(i, m);
      });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      boardPieces.add(im);
    }
    // crumb trails between connected spaces
    const crumbs = [], seen = new Set();
    for (const [id, n] of nodeInfo) {
      for (const nid of n.next) {
        const o = nodeInfo.get(nid); if (!o) continue;
        const key = id < nid ? id + ':' + nid : nid + ':' + id; if (seen.has(key)) continue; seen.add(key);
        const d = Math.hypot(o.x - n.x, o.z - n.z), gap = d - n.r - o.r; if (gap <= 0.2) continue;
        const count = Math.max(1, Math.round(gap / 0.34));
        for (let i = 0; i < count; i++) {
          const k = (n.r + gap * (i + 0.5) / count) / d;
          crumbs.push([lerp(n.x, o.x, k) + (r() - 0.5) * 0.12, lerp(n.z, o.z, k) + (r() - 0.5) * 0.12]);
        }
      }
    }
    if (crumbs.length) {
      const cm = new T.InstancedMesh(cachedGeo('crumb', () => new T.IcosahedronGeometry(0.13, 0)), std('#ffffff', 0.9), crumbs.length);
      const tones = ['#c98d4b', '#b0713a', '#e3b46e', '#a8652e'].map((c) => new T.Color(c));
      crumbs.forEach(([x, z], i) => {
        e.set(r() * 3, r() * 3, r() * 3); q.setFromEuler(e);
        m.compose(new T.Vector3(x, 0.07, z), q, new T.Vector3(0.8 + r() * 0.6, 0.6 + r() * 0.4, 0.8 + r() * 0.6));
        cm.setMatrixAt(i, m); cm.setColorAt(i, tones[(r() * tones.length) | 0]);
      });
      cm.castShadow = true; cm.receiveShadow = true; cm.computeBoundingSphere();
      boardPieces.add(cm);
    }
    // hazard stripes: a caution ring around each space, shown by Art.warn
    const wmat = decalMat(stripeTex(), 0xffffff, { transparent: false, depthWrite: true });
    const wgeo = cachedGeo('warn', () => new T.RingGeometry(0.9, 1.4, 48, 1).rotateX(-PI / 2));
    const wedge = cachedGeo('warnEdge', () => new T.RingGeometry(1.4, 1.5, 48, 1).rotateX(-PI / 2));
    const edgeMat = basic(0x16140f);
    for (const [id, n] of nodeInfo) {
      const w = mesh(wgeo, wmat, n.x, 0.015, n.z, boardPieces); w.visible = false; w.renderOrder = 1;
      mesh(wedge, edgeMat, 0, 0, 0, w);
      w.receiveShadow = true; warnMeshes.set(id, w);
    }
    buildLostThings(boardPieces);
    applyWarn();
  }
  function applyWarn() { for (const [id, w] of warnMeshes) w.visible = warnIds.has(id); }
  function updateWarn(t) {
    for (const [id, w] of warnMeshes) if (w.visible) { w.rotation.y = t * 0.35 + id; const s = 1 + 0.04 * Math.sin(t * 5 + id); w.scale.set(s, 1, s); }
  }
  // Floor height under a point: bunnies step up onto a space.
  const GI = { y: 0, k: 0, r: 0 };
  function groundInfo(x, z) {
    GI.y = 0; GI.k = 0; GI.r = 0;
    if (mode === 'arena') return GI;
    for (const n of nodeInfo.values()) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < n.r + 0.1) {
        const k = 1 - smooth(n.r - 0.4, n.r + 0.1, d);
        if (k > GI.k) { GI.k = k; GI.y = n.top * k; GI.r = n.r; }
      }
    }
    return GI;
  }
  function groundAt(x, z) { return groundInfo(x, z).y; }

  // ---------------------------------------------------------------------------------------
  // Dust bunnies
  // ---------------------------------------------------------------------------------------
  const FUZZ = { base: '#9a9286', mid: '#cbc3b7', tip: '#f6f2ea' };
  let fuzzMat = null, fuzzOutMat = null;
  function fuzzVariant(i) {
    return cachedGeo('fuzz' + i, () => fuzzGeo(1000 + i * 77, { r: 0.42, tufts: cheap ? 200 : 280, wisps: cheap ? 50 : 80, base: FUZZ.base, mid: FUZZ.mid, tip: FUZZ.tip, face: true, cheap }));
  }
  function ringTex() {
    return cachedTex('ring', () => canvasTex(256, 256, (g, w) => {
      const c = w / 2;
      const gr = g.createRadialGradient(c, c, c * 0.6, c, c, c);
      gr.addColorStop(0, 'rgba(20,14,10,0)'); gr.addColorStop(0.08, 'rgba(20,14,10,0.7)'); gr.addColorStop(0.2, 'rgba(255,255,255,1)');
      gr.addColorStop(0.78, 'rgba(255,255,255,1)'); gr.addColorStop(0.9, 'rgba(20,14,10,0.75)'); gr.addColorStop(1, 'rgba(20,14,10,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }));
  }
  function dashTex() {
    return cachedTex('dash', () => canvasTex(256, 256, (g, w) => {
      const c = w / 2; g.strokeStyle = '#ffffff'; g.lineWidth = 18; g.lineCap = 'round';
      for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(c, c, c * 0.88, i / 12 * TAU, i / 12 * TAU + 0.28); g.stroke(); }
    }));
  }
  function buttonEyeTex() {
    return cachedTex('btnEye', () => canvasTex(128, 128, (g, w) => {
      const c = w / 2; g.fillStyle = '#3a2418'; g.fillRect(0, 0, w, w);
      g.strokeStyle = '#6b4630'; g.lineWidth = 10; g.beginPath(); g.arc(c, c, c * 0.8, 0, TAU); g.stroke();
      g.strokeStyle = '#e9dcc0'; g.lineWidth = 7; g.beginPath(); g.moveTo(c - 15, c - 15); g.lineTo(c + 15, c + 15); g.moveTo(c + 15, c - 15); g.lineTo(c - 15, c + 15); g.stroke();
      g.fillStyle = '#0a0605'; for (const [x, y] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) { g.beginPath(); g.arc(c + x, c + y, 8, 0, TAU); g.fill(); }
    }));
  }
  function thimbleBump() {
    return cachedTex('thimble', () => canvasTex(128, 128, (g, w) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, w); g.fillStyle = '#404040';
      for (let y = 6; y < w; y += 12) for (let x = (y / 12) % 2 ? 6 : 0; x < w; x += 12) { g.beginPath(); g.arc(x, y, 3.6, 0, TAU); g.fill(); }
    }, { linear: true, repeat: [6, 3] }));
  }
  function acornTex() {
    return cachedTex('acorn', () => canvasTex(128, 128, (g, w) => {
      g.fillStyle = '#7a5530'; g.fillRect(0, 0, w, w);
      for (let y = 0; y < w; y += 10) for (let x = (y / 10) % 2 ? 6 : 0; x < w; x += 12) {
        g.fillStyle = '#a27a48'; g.beginPath(); g.ellipse(x, y, 6, 5, 0, 0, PI); g.fill();
        g.strokeStyle = '#4a321a'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y, 6, 5, 0, 0, PI); g.stroke();
      }
    }, { repeat: [4, 2] }));
  }

  // Eyes on the front of the ball (+z). Returns {group, update(t)}.
  function makeEyes(kind, colorHex, seed) {
    const g = new T.Group(); const upd = [];
    const spots = [[-0.165, 0.64], [0.165, 0.64]];
    const place = (o, sx, y) => { const d = new T.Vector3(sx, y - 0.5, 0.36).normalize(); o.position.copy(d.multiplyScalar(0.48)).add(new T.Vector3(0, 0.5, 0)); o.lookAt(o.position.clone().add(d.normalize())); g.add(o); return o; };
    spots.forEach(([sx, y], i) => {
      if (kind === 'bead') {
        const e = new T.Group();
        mesh(cachedGeo('bead', () => new T.SphereGeometry(0.09, 16, 12)), std('#050505', 0.08, 0, {}), 0, 0, 0, e);
        mesh(cachedGeo('beadHi', () => new T.SphereGeometry(0.026, 8, 6)), basic(0xffffff), -0.03, 0.035, 0.07, e);
        place(e, sx, y);
      } else if (kind === 'googly') {
        const e = new T.Group();
        const w = mesh(cachedGeo('googW', () => new T.SphereGeometry(0.125, 18, 12).scale(1, 1, 0.45)), std('#fbfbf6', 0.25, 0, {}), 0, 0, 0, e);
        const pupil = mesh(cachedGeo('googP', () => new T.CylinderGeometry(0.058, 0.058, 0.02, 16).rotateX(PI / 2)), std('#080808', 0.3, 0, {}), 0, -0.02, 0.058, e);
        place(e, sx * 1.08, y + 0.02);
        const ph = seed * 0.37 + i * 1.7;
        upd.push((t) => { pupil.position.x = Math.sin(t * 7.1 + ph) * 0.035; pupil.position.y = -0.03 + Math.cos(t * 5.3 + ph) * 0.025; });
        void w;
      } else if (kind === 'sequin') {
        const mat = std(colorHex, 0.15, 1, { emissive: new T.Color(colorHex), emissiveIntensity: 0.2 });
        const e = mesh(cachedGeo('sequin', () => new T.CylinderGeometry(0.105, 0.105, 0.025, 6).rotateX(PI / 2)), mat);
        mesh(cachedGeo('sequinHole', () => new T.CylinderGeometry(0.03, 0.03, 0.03, 8).rotateX(PI / 2)), std('#151515', 0.5, 0, {}), 0, 0, 0.004, e);
        place(e, sx, y);
        const ph = seed * 0.71 + i * 2.1;
        upd.push((t) => { mat.emissiveIntensity = 0.15 + 1.6 * Math.pow(Math.max(0, Math.sin(t * 2.3 + ph)), 12); e.rotation.z = t * 0.6 + ph; });
      } else { // button (default)
        const side = std('#2a1a12', 0.5, 0, {});
        const e = mesh(cachedGeo('btnEye', () => new T.CylinderGeometry(0.11, 0.11, 0.045, 20).rotateX(PI / 2)), [side, std('#ffffff', 0.45, 0, { map: buttonEyeTex() }), side]);
        place(e, sx, y);
      }
    });
    return { group: g, update: (t) => upd.forEach((f) => f(t)) };
  }

  // Hats sit on top of the ball. Returns {group, update(t)}.
  function makeHat(kind, colorHex, seed) {
    const g = new T.Group(); g.position.y = 0.88; let upd = null;
    if (kind === 'bottlecap') {
      const side = std('#c9ccd2', 0.25, 1, {});
      const top = canvasTex(128, 128, (c, w) => { c.fillStyle = colorHex; c.fillRect(0, 0, w, w); c.strokeStyle = '#ffffff'; c.lineWidth = 8; c.beginPath(); c.arc(64, 64, 40, 0, TAU); c.stroke(); starPath(c, 64, 64, 24, 10, 5, -PI / 2); c.fillStyle = '#ffffff'; c.fill(); });
      const m = mesh(cachedGeo('hatCap', () => crownCapGeo(0.27, 0.13, 21, 32)), [side, std('#ffffff', 0.35, 0.3, { map: top }), side], 0.03, 0.02, 0, g);
      m.rotation.z = -0.22; m.rotation.x = -0.08;
    } else if (kind === 'thimble') {
      const prof = [[0, 0.0], [0.235, 0.0], [0.245, 0.04], [0.235, 0.07], [0.215, 0.3], [0.19, 0.37], [0.13, 0.42], [0.06, 0.44], [0, 0.445]];
      const m = mesh(cachedGeo('thimble', () => new T.LatheGeometry(prof.map(([x, y]) => new T.Vector2(x, y)), 28)), std('#d4d6dc', 0.3, 1, { bumpMap: thimbleBump(), bumpScale: 2 }), 0, -0.04, 0, g);
      m.rotation.z = 0.12;
    } else if (kind === 'acorn') {
      const cap = mesh(cachedGeo('acornCap', () => new T.SphereGeometry(0.29, 22, 10, 0, TAU, 0, PI / 2).scale(1, 0.62, 1)), std('#ffffff', 0.9, 0, { map: acornTex() }), 0, -0.02, 0, g);
      mesh(cachedGeo('acornRim', () => new T.TorusGeometry(0.28, 0.04, 6, 24).rotateX(PI / 2)), std('#5e3f20', 0.9), 0, -0.02, 0, cap);
      const stem = mesh(cachedGeo('acornStem', () => new T.CylinderGeometry(0.028, 0.04, 0.16, 6)), std('#4d3418', 0.9), 0.02, 0.22, 0, cap);
      stem.rotation.z = -0.4; cap.rotation.z = 0.15;
    } else if (kind === 'paperclip') {
      const geo = cachedGeo('clip', () => {
        const pts = [[0, -0.05], [0, 0.18], [0.055, 0.2], [0.06, 0.62], [0.0, 0.69], [-0.06, 0.62], [-0.06, 0.28], [-0.0, 0.22], [0.035, 0.28], [0.035, 0.55], [0, 0.59], [-0.032, 0.55], [-0.032, 0.36]];
        const curve = new T.CatmullRomCurve3(pts.map(([x, y]) => new T.Vector3(x, y, 0)), false, 'centripetal');
        return new T.TubeGeometry(curve, 90, 0.016, 6, false);
      });
      const clip = new T.Group(); g.add(clip);
      mesh(geo, std('#d5d8de', 0.22, 1, {}), 0, 0, 0, clip);
      mesh(cachedGeo('clipBead', () => new T.SphereGeometry(0.05, 10, 8)), std(colorHex, 0.35, 0, {}), 0, 0.71, 0, clip);
      const ph = seed * 0.9;
      upd = (t) => { clip.rotation.z = Math.sin(t * 3.1 + ph) * 0.16; clip.rotation.x = Math.sin(t * 2.3 + ph) * 0.08; };
    } else if (kind === 'ribbon') {
      const mat = std('#e2335f', 0.32, 0.1, {});
      const loop = cachedGeo('bowLoop', () => new T.TorusGeometry(0.12, 0.042, 8, 18).scale(1.25, 0.8, 0.7));
      const l1 = mesh(loop, mat, -0.13, 0.08, 0, g); l1.rotation.z = 0.35;
      const l2 = mesh(loop, mat, 0.13, 0.08, 0, g); l2.rotation.z = -0.35;
      mesh(cachedGeo('bowKnot', () => new T.SphereGeometry(0.065, 12, 8).scale(1, 1, 0.8)), mat, 0, 0.07, 0, g);
      const tail = cachedGeo('bowTail', () => new T.BoxGeometry(0.06, 0.2, 0.02).translate(0, -0.1, 0));
      const t1 = mesh(tail, mat, -0.02, 0.05, 0.02, g); t1.rotation.z = -0.5;
      const t2 = mesh(tail, mat, 0.02, 0.05, 0.02, g); t2.rotation.z = 0.5;
      g.position.set(0.1, 0.86, 0.08); g.rotation.z = -0.3; g.rotation.x = 0.2;
    }
    return { group: g, update: upd };
  }

  function makeBunnyFigure(id, look) {
    const color = (look && typeof look.color === 'string') ? look.color : '#e8553e';
    const seed = hashStr(id);
    const root = new T.Group(), squash = new T.Group(), spin = new T.Group(), body = new T.Group();
    root.add(squash); squash.add(spin); spin.position.y = 0.5; spin.add(body); body.position.y = -0.5;
    const fuzz = mesh(fuzzVariant(seed % 3), fuzzMat, 0, 0.5, 0, body);
    fuzz.rotation.y = (seed % 17) * 0.37;
    const feet = mesh(cachedGeo('feet', () => mergeParts([
      { geo: new T.SphereGeometry(0.13, 12, 8), matrix: M4(-0.19, 0.06, 0.22, 0, 0, 0, 1, 0.55, 1.35), c0: '#5c5248', c1: '#7d7266' },
      { geo: new T.SphereGeometry(0.13, 12, 8), matrix: M4(0.19, 0.06, 0.22, 0, 0, 0, 1, 0.55, 1.35), c0: '#5c5248', c1: '#7d7266' }])), std('#ffffff', 0.95, 0, { vertexColors: true }), 0, 0, 0, body);
    const scarfMat = std(color, 0.85, 0, {});
    const scarf = new T.Group(); body.add(scarf);
    mesh(cachedGeo('scarf', () => new T.TorusGeometry(0.42, 0.075, 8, 28).rotateX(PI / 2)), scarfMat, 0, 0.3, 0, scarf);
    const tailG = cachedGeo('scarfTail', () => new T.BoxGeometry(0.13, 0.3, 0.05).translate(0, -0.15, 0));
    const t1 = mesh(tailG, scarfMat, 0.24, 0.3, 0.36, scarf); t1.rotation.set(0.35, -0.5, 0.25);
    const t2 = mesh(tailG, scarfMat, 0.3, 0.29, 0.3, scarf); t2.rotation.set(0.35, -0.6, -0.15);
    mesh(cachedGeo('scarfKnot', () => new T.SphereGeometry(0.08, 10, 8)), scarfMat, 0.27, 0.31, 0.34, scarf);
    scarf.rotation.z = 0.06;
    const eyes = makeEyes(look && look.eyes, color, seed % 100); body.add(eyes.group);
    const hat = makeHat(look && look.hat, color, seed % 100); body.add(hat.group);
    shadows(root, true, false);
    // floor pieces: colour ring, turn glow, contact shadow
    const floor = new T.Group();
    const ringMat = decalMat(ringTex(), color, { toneMapped: false });
    const ring = mesh(cachedGeo('ring', () => new T.RingGeometry(0.5, 0.92, 48, 1).rotateX(-PI / 2)), ringMat, 0, 0.02, 0, floor); ring.renderOrder = 2;
    const dashMat = decalMat(dashTex(), color, { toneMapped: false, opacity: 0.95 });
    const dash = mesh(cachedGeo('dash', () => new T.PlaneGeometry(2.3, 2.3).rotateX(-PI / 2)), dashMat, 0, 0.025, 0, floor); dash.renderOrder = 3;
    const glowMat = decalMat(glowTex(), color, { blending: T.AdditiveBlending, toneMapped: false, opacity: 0.6 });
    const glow = mesh(cachedGeo('glow', () => new T.PlaneGeometry(2.6, 2.6).rotateX(-PI / 2)), glowMat, 0, 0.03, 0, floor); glow.renderOrder = 3;
    const blobMat = decalMat(blobTex(), 0xffffff, { opacity: 0.9 });
    const blob = mesh(cachedGeo('blob', () => new T.PlaneGeometry(1.5, 1.5).rotateX(-PI / 2)), blobMat, 0, 0.018, 0, floor); blob.renderOrder = 1;
    return {
      id, look, color: new T.Color(color), seed, phase: (seed % 1000) / 159,
      root, squash, spin, body, fuzz, scarfMat, ring, ringMat, dash, dashMat, glow, glowMat, blob, blobMat, floor, eyes, hat,
      pose: { x: 0, z: 0, y: 0, scale: 1, face: 0, squash: 0, visible: true, spin: 0, turn: false, out: false },
    };
  }
  const GREY = new T.Color('#8c8c8c'), WHITE = new T.Color('#ffffff'), TMP_C = new T.Color();
  function poseBunny(b, t, show) {
    const P = b.pose;
    const vis = show && P.visible !== false;
    b.root.visible = vis; b.floor.visible = vis;
    if (!vis) return;
    const sc = Math.max(0.05, num(P.scale, 1));
    const x = num(P.x, 0), z = num(P.z, 0), gi = groundInfo(x, z), gy = gi.y, hop = Math.max(0, num(P.y, 0));
    // on a space the colour ring hugs the cap's rim on the floor, so it reads on every kind
    const rs = lerp(1, (gi.r + 0.36) / 0.92, gi.k) / sc;
    b.ring.scale.set(rs, 1, rs); b.ring.position.y = (0.02 - gy) / sc;
    b.root.position.set(x, gy + hop, z); b.root.rotation.y = num(P.face, 0); b.root.scale.setScalar(sc);
    b.floor.position.set(x, gy, z); b.floor.scale.setScalar(sc);
    const out = !!P.out, turn = !!P.turn && !out;
    const s = clamp(num(P.squash, 0), -1, 1) * 0.45 + (out ? 0 : 0.03 * Math.sin(t * 2.6 + b.phase));
    const sy = 1 + s, sxz = 1 / Math.sqrt(sy);
    b.squash.scale.set(sxz, sy, sxz);
    b.spin.rotation.x = num(P.spin, 0);
    b.body.rotation.z = out ? 0.25 : 0.045 * Math.sin(t * 1.7 + b.phase);
    b.fuzz.material = out ? fuzzOutMat : fuzzMat;
    b.scarfMat.color.copy(out ? GREY : b.color);
    if (out) b.ringMat.color.copy(GREY);
    else if (turn) b.ringMat.color.copy(b.color).lerp(WHITE, 0.2 + 0.2 * Math.sin(t * 6));
    else b.ringMat.color.copy(b.color);
    b.ringMat.opacity = out ? 0.6 : 1;
    b.dash.visible = turn; b.glow.visible = turn;
    if (turn) {
      b.dash.rotation.y = t * 1.2;
      const pulse = 1 + 0.08 * Math.sin(t * 6);
      b.dash.scale.set(pulse, 1, pulse);
      b.glowMat.opacity = 0.45 + 0.25 * Math.sin(t * 6);
    }
    const k = 1 / (1 + hop * 0.6);
    b.blob.scale.set(k, 1, k); b.blobMat.opacity = 0.9 * k;
    if (b.eyes.update) b.eyes.update(t);
    if (b.hat.update) b.hat.update(t);
  }

  // ---------------------------------------------------------------------------------------
  // The Dog
  // ---------------------------------------------------------------------------------------
  function makeDog() {
    const root = new T.Group(), body = new T.Group(); root.add(body);
    const coat = std('#c58a4c', 0.85), dark = std('#6b4022', 0.9), light = std('#efd5ab', 0.85);
    const black = std('#151010', 0.2, 0, {}), pink = std('#e7798e', 0.45), red = std('#c42a2a', 0.55), gold = std('#e8b84a', 0.3, 1, {});
    const torso = mesh(new T.CapsuleGeometry(0.95, 2.1, 6, 16), coat, 0, 2.45, -0.1, body); torso.rotation.x = PI / 2;
    const belly = mesh(new T.CapsuleGeometry(0.78, 1.6, 6, 14), light, 0, 2.15, 0.0, body); belly.rotation.x = PI / 2;
    const spots = mesh(new T.SphereGeometry(0.6, 12, 8), dark, 0.55, 2.95, -0.7, body); spots.scale.set(0.8, 0.5, 1.1);
    const legs = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const leg = new T.Group(); leg.position.set(sx * 0.6, 1.95, sz * 1.15); body.add(leg);
      mesh(new T.CapsuleGeometry(0.3, 1.35, 4, 10), coat, 0, -0.85, 0, leg);
      const paw = mesh(new T.SphereGeometry(0.37, 12, 8), light, 0, -1.78, 0.12, leg); paw.scale.set(1, 0.55, 1.3);
      legs.push(leg);
    }
    const neck = mesh(new T.CapsuleGeometry(0.58, 0.7, 4, 12), coat, 0, 3.05, 1.4, body); neck.rotation.x = 0.7;
    const collar = mesh(new T.TorusGeometry(0.62, 0.15, 10, 26), red, 0, 3.0, 1.38, body); collar.rotation.x = 0.7 - PI / 2;
    const tag = mesh(new T.CylinderGeometry(0.17, 0.17, 0.05, 16), gold, 0, 2.5, 1.85, body); tag.rotation.x = PI / 2 - 0.3;
    const head = new T.Group(); head.position.set(0, 3.55, 1.9); body.add(head);
    const skull = mesh(new T.SphereGeometry(0.84, 20, 16), coat, 0, 0, 0, head); skull.scale.set(1, 0.92, 1);
    const muzzle = mesh(new T.CapsuleGeometry(0.4, 0.55, 6, 14), light, 0, -0.22, 0.78, head); muzzle.rotation.x = PI / 2;
    const nose = mesh(new T.SphereGeometry(0.18, 12, 10), black, 0, -0.06, 1.38, head); nose.scale.set(1.35, 0.9, 1);
    for (const sx of [-1, 1]) {
      mesh(new T.SphereGeometry(0.13, 12, 10), black, sx * 0.34, 0.2, 0.66, head);
      mesh(new T.SphereGeometry(0.04, 6, 6), basic(0xffffff), sx * 0.34 - 0.04, 0.25, 0.78, head);
      const brow = mesh(new T.CapsuleGeometry(0.06, 0.2, 3, 6), dark, sx * 0.33, 0.4, 0.66, head); brow.rotation.z = PI / 2 + sx * 0.25;
    }
    const ears = [];
    for (const sx of [-1, 1]) {
      const pivot = new T.Group(); pivot.position.set(sx * 0.66, 0.42, -0.1); head.add(pivot);
      const ear = mesh(new T.SphereGeometry(0.5, 14, 10), dark, sx * 0.08, -0.55, 0, pivot); ear.scale.set(0.3, 1.05, 0.62);
      pivot.userData.sx = sx; ears.push(pivot);
    }
    const jaw = new T.Group(); jaw.position.set(0, -0.42, 0.42); head.add(jaw);
    const jawM = mesh(new T.CapsuleGeometry(0.3, 0.45, 4, 12), light, 0, -0.05, 0.36, jaw); jawM.rotation.x = PI / 2; jawM.scale.set(1, 1, 0.7);
    const mouth = mesh(new T.SphereGeometry(0.3, 12, 8), std('#5a1c22', 0.6), 0, 0.06, 0.45, jaw); mouth.scale.set(1, 0.35, 1.2);
    const tongue = mesh(new T.CapsuleGeometry(0.17, 0.4, 4, 10), pink, 0, 0.0, 0.65, jaw); tongue.rotation.x = PI / 2 + 0.6; tongue.scale.set(1.25, 1, 0.35);
    const tailPivot = new T.Group(); tailPivot.position.set(0, 2.85, -1.9); body.add(tailPivot);
    const tail = mesh(new T.CapsuleGeometry(0.14, 1.0, 4, 8), coat, 0, 0.5, -0.25, tailPivot); tail.rotation.x = -0.6;
    shadows(root, true, false);
    return {
      root,
      update(P, t) {
        const a = clamp(num(P.act, 0), 0, 1), lunge = Math.sin(a * PI * 0.5);
        body.position.z = 0.8 * lunge; body.position.y = 0.25 * Math.sin(a * PI);
        body.rotation.x = -0.12 * lunge;
        legs[0].rotation.x = legs[1].rotation.x = -0.5 * lunge; legs[2].rotation.x = legs[3].rotation.x = 0.35 * lunge;
        head.rotation.x = -0.4 * lunge + 0.04 * Math.sin(t * 2.1);
        head.rotation.z = 0.06 * Math.sin(t * 1.3) * (1 - a);
        jaw.rotation.x = 0.6 * a + 0.12 * (1 - a) * (0.5 + 0.5 * Math.sin(t * 9));
        for (const e of ears) { e.rotation.x = -0.9 * lunge; e.rotation.z = e.userData.sx * (0.22 + 0.5 * lunge) + 0.05 * Math.sin(t * 3 + e.userData.sx); }
        tailPivot.rotation.z = Math.sin(t * (9 + 10 * a)) * 0.55;
        torso.scale.set(1, 1, 1 + 0.025 * Math.sin(t * 3.2));
      },
    };
  }

  // ---------------------------------------------------------------------------------------
  // The Cat
  // ---------------------------------------------------------------------------------------
  function makeCat() {
    const root = new T.Group(), body = new T.Group(); root.add(body);
    const tabby = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = '#5a5f6e'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#2c303a';
      for (let i = 0; i < 9; i++) { const y = 8 + i * 14; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + i) * 4); g.lineTo(w, y + 6); for (let x = w; x >= 0; x -= 16) g.lineTo(x, y + 6 + Math.sin(x * 0.05 + i) * 3); g.fill(); }
    });
    const fur = std('#ffffff', 0.75, 0, { map: tabby }), plain = std('#4c5160', 0.75), cream = std('#e9e4da', 0.8), pinkM = std('#e39aa8', 0.5);
    const torso = mesh(new T.CapsuleGeometry(0.55, 1.75, 6, 16), fur, 0, 1.35, -0.05, body); torso.rotation.x = PI / 2;
    const chest = mesh(new T.SphereGeometry(0.5, 14, 10), cream, 0, 1.25, 0.85, body); chest.scale.set(0.85, 1, 0.7);
    const legs = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const leg = new T.Group(); leg.position.set(sx * 0.3, 1.05, sz * 0.85); body.add(leg);
      mesh(new T.CapsuleGeometry(0.15, 0.85, 4, 8), plain, 0, -0.5, 0, leg);
      const paw = mesh(new T.SphereGeometry(0.18, 10, 8), cream, 0, -1.0, 0.05, leg); paw.scale.set(1, 0.6, 1.25);
      legs.push(leg);
    }
    const head = new T.Group(); head.position.set(0, 1.95, 1.3); body.add(head);
    const skull = mesh(new T.SphereGeometry(0.56, 20, 16), plain, 0, 0, 0, head); skull.scale.set(1.12, 0.93, 0.95);
    const muzzle = mesh(new T.SphereGeometry(0.26, 14, 10), cream, 0, -0.2, 0.42, head); muzzle.scale.set(1.25, 0.75, 0.8);
    mesh(new T.SphereGeometry(0.06, 8, 6), pinkM, 0, -0.08, 0.6, head);
    const eyeMat = std('#c9e63a', 0.2, 0, { emissive: new T.Color('#9ccc2a'), emissiveIntensity: 0.6 });
    const slitMat = std('#060606', 0.3);
    for (const sx of [-1, 1]) {
      const e = mesh(new T.SphereGeometry(0.13, 14, 10), eyeMat, sx * 0.24, 0.06, 0.44, head); e.scale.set(1.1, 0.62, 0.5); e.rotation.z = sx * -0.25;
      mesh(new T.BoxGeometry(0.035, 0.15, 0.03), slitMat, sx * 0.24, 0.06, 0.505, head);
      const ear = new T.Group(); ear.position.set(sx * 0.34, 0.38, -0.02); ear.rotation.z = sx * -0.32; head.add(ear);
      mesh(new T.ConeGeometry(0.22, 0.5, 4), plain, 0, 0.2, 0, ear).rotation.y = PI / 4;
      mesh(new T.ConeGeometry(0.12, 0.32, 4), pinkM, 0, 0.16, 0.07, ear).rotation.y = PI / 4;
      for (let i = 0; i < 3; i++) {
        const w = mesh(new T.CylinderGeometry(0.008, 0.008, 0.7, 3), basic(0xf4f1ea), sx * 0.45, -0.18 + i * 0.05, 0.42, head);
        w.rotation.z = PI / 2 + sx * (i - 1) * 0.12;
      }
    }
    const tailPivot = new T.Group(); tailPivot.position.set(0, 1.45, -1.2); body.add(tailPivot);
    const tc = new T.CatmullRomCurve3([[0, 0, 0], [0, 0.4, -0.35], [0.05, 1.1, -0.45], [0.1, 1.7, -0.3], [0.3, 1.95, 0.0], [0.5, 1.85, 0.12]].map((p) => new T.Vector3(p[0], p[1], p[2])));
    const tailGeo = new T.TubeGeometry(tc, 40, 0.14, 8, false);
    const tp = tailGeo.attributes.position; // taper toward the tip
    for (let i = 0; i < tp.count; i++) {
      const seg = Math.floor(i / 9) / 40, k = 1 - seg * 0.55;
      const c = tc.getPointAt(Math.min(1, seg));
      tp.setXYZ(i, c.x + (tp.getX(i) - c.x) * k, c.y + (tp.getY(i) - c.y) * k, c.z + (tp.getZ(i) - c.z) * k);
    }
    tailGeo.computeVertexNormals();
    mesh(tailGeo, plain, 0, 0, 0, tailPivot);
    shadows(root, true, false);
    return {
      root,
      update(P, t) {
        const a = clamp(num(P.act, 0), 0, 1);
        const crouch = smooth(0, 0.55, a) * (1 - smooth(0.6, 0.85, a));
        const leap = smooth(0.55, 1, a);
        const arc = Math.sin(leap * PI);
        body.position.set(0, -0.45 * crouch + 1.1 * arc, 1.8 * leap);
        body.rotation.x = 0.12 * crouch - 0.25 * arc;
        for (let i = 0; i < 4; i++) legs[i].rotation.x = (i < 2 ? -1 : 1) * 0.9 * arc + (i < 2 ? 0.3 : -0.3) * crouch;
        head.rotation.x = 0.15 * crouch + 0.04 * Math.sin(t * 1.5);
        head.rotation.y = 0.12 * Math.sin(t * 0.7) * (1 - a);
        tailPivot.rotation.z = Math.sin(t * (1.6 + 8 * crouch)) * (0.12 + 0.35 * crouch);
        tailPivot.rotation.x = -0.2 * arc;
        torso.scale.set(1, 1, 1 + 0.18 * arc);
      },
    };
  }

  // ---------------------------------------------------------------------------------------
  // The Vacuum
  // ---------------------------------------------------------------------------------------
  function makeVacuum() {
    const root = new T.Group(), shake = new T.Group(); root.add(shake);
    const redP = std('#b31c22', 0.32, 0.1, {}), blackP = std('#1a1b1f', 0.5), chrome = std('#cfd3da', 0.18, 1, {}), charcoal = std('#2d3036', 0.45);
    const mouthMat = std('#050404', 0.9, 0, { emissive: new T.Color('#ff4a12'), emissiveIntensity: 0.2 });
    const lightMat = std('#fff0c8', 0.3, 0, { emissive: new T.Color('#ffe7a6'), emissiveIntensity: 1.3 });
    // nozzle head
    const head = new T.Group(); shake.add(head);
    mesh(new T.BoxGeometry(4.3, 0.5, 2.0), blackP, 0, 0.32, -0.05, head);
    mesh(new T.BoxGeometry(4.0, 0.55, 1.55), redP, 0, 0.78, -0.2, head);
    const bump = mesh(new T.CylinderGeometry(0.42, 0.42, 4.0, 20, 1, false, 0, PI), redP, 0, 0.62, 0.55, head); bump.rotation.z = PI / 2; bump.rotation.x = 0;
    mesh(new T.BoxGeometry(4.36, 0.12, 2.06), chrome, 0, 0.58, -0.05, head);
    const mouth = mesh(new T.BoxGeometry(3.8, 0.34, 0.24), mouthMat, 0, 0.22, 0.92, head);
    // brush roll with bristle rows, visible through the mouth
    const brushTex = canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#3a2a1a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e0a64a'; for (let i = -h; i < w + h; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 7, 0); g.lineTo(i + 7 + h, h); g.lineTo(i + h, h); g.fill(); } }, { repeat: [1, 6] });
    const brush = new T.Group(); brush.position.set(0, 0.24, 0.78); head.add(brush);
    const roll = mesh(new T.CylinderGeometry(0.22, 0.22, 3.7, 14), std('#ffffff', 0.8, 0, { map: brushTex }), 0, 0, 0, brush); roll.rotation.z = PI / 2;
    // teeth: stiff bristles along the lip
    const teeth = new T.InstancedMesh(new T.ConeGeometry(0.07, 0.26, 4), std('#e9e2cf', 0.6), 26);
    const m = new T.Matrix4();
    for (let i = 0; i < 26; i++) { m.compose(new T.Vector3(-1.8 + i * 0.144, 0.33, 1.02), new T.Quaternion().setFromEuler(new T.Euler(PI, 0, 0)), new T.Vector3(1, 1 + (i % 2) * 0.4, 1)); teeth.setMatrixAt(i, m); }
    head.add(teeth);
    const lights = [];
    for (const sx of [-1, 1]) { const l = mesh(new T.BoxGeometry(0.85, 0.2, 0.08), lightMat, sx * 0.85, 0.86, 0.6, head); l.rotation.z = sx * 0.28; l.rotation.x = -0.35; lights.push(l); }
    for (const sx of [-1, 1]) { const w = mesh(new T.CylinderGeometry(0.42, 0.42, 0.32, 18), blackP, sx * 2.2, 0.42, -0.75, head); w.rotation.z = PI / 2; mesh(new T.CylinderGeometry(0.2, 0.2, 0.34, 12), chrome, 0, 0, 0, w); }
    // column, bag, handle
    const col = new T.Group(); col.position.set(0, 0.95, -0.85); col.rotation.x = -0.2; shake.add(col);
    mesh(new T.SphereGeometry(0.5, 14, 10), chrome, 0, 0, 0, col);
    const ventTex = canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#2d3036'; g.fillRect(0, 0, w, h); g.fillStyle = '#0c0c0e'; for (let x = 4; x < w; x += 10) g.fillRect(x, 14, 5, 36); }, { repeat: [3, 1] });
    mesh(new T.CylinderGeometry(0.82, 0.95, 1.5, 22), std('#ffffff', 0.5, 0.2, { map: ventTex }), 0, 0.85, 0, col);
    mesh(new T.CapsuleGeometry(0.5, 4.2, 4, 12), charcoal, 0, 3.6, -0.3, col);
    const bagTex = canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = '#8d1d23'; g.fillRect(0, 0, w, h);
      const r = prng(8); for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,200,190,0.06)'; g.fillRect(r() * w, r() * h, 2, 1); }
      g.strokeStyle = '#e6c9a8'; g.lineWidth = 2; g.setLineDash([6, 5]);
      g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.5, h); g.stroke();
      g.beginPath(); g.moveTo(0, h * 0.15); g.lineTo(w, h * 0.15); g.moveTo(0, h * 0.85); g.lineTo(w, h * 0.85); g.stroke();
    });
    const bag = new T.Group(); bag.position.set(0, 3.5, 0.35); col.add(bag);
    const bagM = mesh(new T.CapsuleGeometry(0.98, 2.6, 8, 22), std('#ffffff', 0.95, 0, { map: bagTex }), 0, 0, 0, bag); bagM.scale.set(1.15, 1, 0.92);
    mesh(new T.TorusGeometry(0.75, 0.12, 8, 24).rotateX(PI / 2), chrome, 0, 2.15, 0, bag);
    mesh(new T.CylinderGeometry(0.15, 0.15, 1.5, 10), chrome, 0, 6.3, -0.3, col);
    const grip = mesh(new T.TorusGeometry(0.5, 0.14, 10, 26, PI), blackP, 0, 7.0, -0.3, col); grip.rotation.y = PI / 2;
    // a fat orange cord, wound on the back and trailing across the floor
    const cordMat = std('#ee7a1c', 0.55);
    for (let i = 0; i < 4; i++) { const w = mesh(new T.TorusGeometry(0.46, 0.08, 6, 20).scale(1, 1.6, 1), cordMat, 0, 3.2 + i * 0.22, -0.8, col); w.rotation.x = PI / 2 + 0.1; w.rotation.y = 0.15 * i; }
    const cordCurve = new T.CatmullRomCurve3([[0.3, 0.9, -1.6], [0.4, 0.25, -2.3], [1.4, 0.1, -3.2], [0.2, 0.1, -4.6], [-1.6, 0.1, -5.6], [-0.6, 0.1, -7.4], [1.4, 0.1, -8.6], [3.0, 0.1, -11]].map((p) => new T.Vector3(p[0], p[1], p[2])));
    mesh(new T.TubeGeometry(cordCurve, 120, 0.1, 6, false), cordMat, 0, 0, 0, root);
    // a red menace glow on the floor ahead of the mouth while it roars
    const floorGlowMat = decalMat(glowTex(), 0xff3a10, { blending: T.AdditiveBlending, opacity: 0, toneMapped: false });
    const floorGlow = mesh(new T.PlaneGeometry(6, 4).rotateX(-PI / 2), floorGlowMat, 0, 0.03, 1.7, root); floorGlow.renderOrder = 3;
    shadows(root, true, false); floorGlow.castShadow = false;
    const hot = new T.Color('#ff3018'), warm = new T.Color('#ffe7a6');
    let spinA = 0, lastT2 = null;
    return {
      root,
      mouthWorld: new T.Vector3(),
      update(P, t) {
        const a = clamp(num(P.act, 0), 0, 1);
        const dt = lastT2 == null ? 0 : clamp(t - lastT2, 0, 0.1); lastT2 = t;
        const hum = 0.012 + 0.07 * a;
        shake.position.set(Math.sin(t * 61) * hum + Math.sin(t * 37.3) * hum * 0.6, Math.abs(Math.sin(t * 47)) * hum * 0.8, Math.sin(t * 53.1) * hum * 0.5);
        shake.rotation.z = Math.sin(t * 29) * 0.012 * a;
        spinA += dt * (5 + 45 * a); brush.rotation.x = spinA;
        mouthMat.emissiveIntensity = 0.25 + 3.2 * a * (0.8 + 0.2 * Math.sin(t * 40));
        lightMat.emissive.copy(warm).lerp(hot, a); lightMat.emissiveIntensity = 1.3 + 1.5 * a;
        const puff = 1 + 0.05 * a + 0.05 * a * Math.sin(t * 24);
        bag.scale.set(puff, 1 + 0.03 * a * Math.sin(t * 24 + 1), puff);
        floorGlowMat.opacity = 0.65 * a;
        root.updateMatrixWorld();
        this.mouthWorld.set(0, 0.25, 1.1); root.localToWorld(this.mouthWorld);
        this.act = a;
      },
    };
  }

  // ---------------------------------------------------------------------------------------
  // The Shiny Thing: a gem earring hovering over its space
  // ---------------------------------------------------------------------------------------
  function makeShiny() {
    const root = new T.Group(), hover = new T.Group(); root.add(hover); hover.scale.setScalar(1.5);
    const gemGeo = mergeParts([
      { geo: new T.CylinderGeometry(0.3, 0.5, 0.24, 8).translate(0, 0.12, 0), c0: '#ffffff' },
      { geo: new T.ConeGeometry(0.5, 0.75, 8).rotateX(PI).translate(0, -0.375, 0), c0: '#ffffff' },
    ]);
    gemGeo.computeVertexNormals();
    const gemMat = new T.MeshStandardMaterial({ color: '#54e8ff', roughness: 0.04, metalness: 0.35, emissive: new T.Color('#1aa6c8'), emissiveIntensity: 0.55, flatShading: true });
    const gem = mesh(gemGeo, gemMat, 0, 0, 0, hover);
    const gold = std('#f0c24a', 0.22, 1, {});
    mesh(new T.TorusGeometry(0.5, 0.045, 6, 24).rotateX(PI / 2), gold, 0, 0.0, 0, gem);
    for (let i = 0; i < 4; i++) { const p = mesh(new T.CylinderGeometry(0.03, 0.03, 0.22, 5), gold, Math.cos(i * PI / 2) * 0.33, 0.27, Math.sin(i * PI / 2) * 0.33, gem); p.rotation.z = Math.cos(i * PI / 2) * -0.4; p.rotation.x = Math.sin(i * PI / 2) * 0.4; }
    const hook = new T.CatmullRomCurve3([[0, 0.24, 0], [0, 0.45, 0], [0.12, 0.7, 0], [0.0, 0.92, 0], [-0.22, 0.82, 0], [-0.28, 0.55, 0]].map((p) => new T.Vector3(p[0], p[1], p[2])));
    mesh(new T.TubeGeometry(hook, 40, 0.035, 6, false), gold, 0, 0, 0, gem);
    const halo = new T.Sprite(new T.SpriteMaterial({ map: glowTex(), color: 0x7ff2ff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false }));
    halo.scale.set(2.2, 2.2, 1); hover.add(halo);
    const floorMat = decalMat(glowTex(), 0x6fe6ff, { blending: T.AdditiveBlending, opacity: 0.55, toneMapped: false });
    const floor = mesh(new T.PlaneGeometry(3.6, 3.6).rotateX(-PI / 2), floorMat, 0, 0.26, 0, root); floor.renderOrder = 3;
    gem.castShadow = true;
    return {
      root,
      update(t) {
        hover.position.y = 1.9 + Math.sin(t * 2.1) * 0.14;
        gem.rotation.y = t * 1.3; gem.rotation.z = Math.sin(t * 1.1) * 0.12;
        const tw = Math.pow(Math.max(0, Math.sin(t * 3.3)), 10);
        gemMat.emissiveIntensity = 0.5 + 1.2 * tw;
        halo.material.opacity = 0.4 + 0.3 * tw + 0.1 * Math.sin(t * 2);
        floorMat.opacity = 0.4 + 0.15 * Math.sin(t * 2.1);
      },
    };
  }

  // ---------------------------------------------------------------------------------------
  // The die: a sugar cube with pips, 1..10
  // ---------------------------------------------------------------------------------------
  const PIPS = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
    7: [[-1, -1], [-1, 0], [-1, 1], [0, 0], [1, -1], [1, 0], [1, 1]],
    8: [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
    9: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
    10: [[-1, -1.1], [0, -1.1], [1, -1.1], [-1.5, 0], [-0.5, 0], [0.5, 0], [1.5, 0], [-1, 1.1], [0, 1.1], [1, 1.1]],
  };
  function dieFaceTex(v) {
    return cachedTex('die' + v, () => canvasTex(128, 128, (g, w) => {
      const r = prng(500 + v);
      g.fillStyle = '#f7f3ea'; g.fillRect(0, 0, w, w);
      for (let i = 0; i < 900; i++) { const s = 1 + r() * 3; g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.9)' : `rgba(200,190,170,${0.15 + r() * 0.25})`; g.fillRect(r() * w, r() * w, s, s); }
      const pr = v >= 7 ? 9 : 11, step = v === 10 ? 24 : (v >= 7 ? 32 : 36);
      for (const [px, py] of PIPS[v] || PIPS[1]) {
        const x = w / 2 + px * step, y = w / 2 + py * step;
        g.fillStyle = '#5b2f17'; g.beginPath(); g.arc(x, y, pr, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,220,180,0.35)'; g.beginPath(); g.arc(x - pr * 0.3, y - pr * 0.3, pr * 0.35, 0, TAU); g.fill();
      }
    }));
  }
  function makeDie() {
    const root = new T.Group(), cube = new T.Group(); root.add(cube); cube.scale.setScalar(1.3);
    const mats = []; for (let i = 0; i < 6; i++) mats.push(new T.MeshStandardMaterial({ map: dieFaceTex(1), roughness: 0.85, color: 0xffffff }));
    const geo = new T.BoxGeometry(1, 1, 1, 3, 3, 3);
    const p = geo.attributes.position; // soften the corners a little
    for (let i = 0; i < p.count; i++) {
      V.fromBufferAttribute(p, i); const c = V.clone().clampScalar(-0.38, 0.38); const d = V.clone().sub(c);
      if (d.length() > 0) d.setLength(Math.min(d.length(), 0.12)); V.copy(c).add(d); p.setXYZ(i, V.x, V.y, V.z);
    }
    geo.computeVertexNormals();
    const m = mesh(geo, mats, 0, 0, 0, cube); m.castShadow = true;
    const blobMat = decalMat(blobTex(), 0xffffff, { opacity: 0.6 });
    const blob = mesh(new T.PlaneGeometry(1.6, 1.6).rotateX(-PI / 2), blobMat, 0, 0.02, 0, root); blob.renderOrder = 1;
    const restQ = new T.Quaternion().setFromEuler(new T.Euler(0.42, 0.35, 0, 'YXZ'));
    // BoxGeometry material order: +x, -x, +y, -y, +z, -z
    const setFaces = (top, sides) => {
      const vals = [sides(1), sides(2), top, sides(3), sides(4), sides(5)];
      vals.forEach((v, i) => { const tex = dieFaceTex(clamp(v | 0, 1, 10)); if (mats[i].map !== tex) { mats[i].map = tex; mats[i].needsUpdate = true; } });
    };
    return {
      root, cube, mats, blob, blobMat, restQ, setFaces,
    };
  }

  // ---------------------------------------------------------------------------------------
  // Arena: a patterned rug with the house around it, and fluff bits
  // ---------------------------------------------------------------------------------------
  function rugTex(w, d) {
    const W = 1024, H = Math.round(1024 * d / w);
    return canvasTex(W, H, (g) => {
      const r = prng(1313);
      const rust = '#9a3a2c', indigo = '#2c3e6b', cream = '#eadcc0', mustard = '#d6a440', teal = '#2f7d78';
      g.fillStyle = rust; g.fillRect(0, 0, W, H);
      const band = (inset, col, wd) => { g.strokeStyle = col; g.lineWidth = wd; g.strokeRect(inset, inset, W - inset * 2, H - inset * 2); };
      band(14, cream, 20); band(40, indigo, 26);
      // zigzag in the indigo band
      g.strokeStyle = mustard; g.lineWidth = 5; g.beginPath();
      for (let x = 40; x <= W - 40; x += 18) g.lineTo(x, (x / 18) % 2 ? 33 : 47);
      g.stroke(); g.beginPath(); for (let x = 40; x <= W - 40; x += 18) g.lineTo(x, H - ((x / 18) % 2 ? 33 : 47)); g.stroke();
      band(66, cream, 6);
      // diamond lattice field
      const cell = 64;
      for (let y = 100; y < H - 80; y += cell) for (let x = 100; x < W - 80; x += cell) {
        const cx = x + cell / 2, cy = y + cell / 2, alt = ((x + y) / cell) % 2;
        g.fillStyle = alt ? indigo : '#7e2f24'; g.beginPath(); g.moveTo(cx, cy - 26); g.lineTo(cx + 26, cy); g.lineTo(cx, cy + 26); g.lineTo(cx - 26, cy); g.closePath(); g.fill();
        g.fillStyle = alt ? mustard : cream; g.beginPath(); g.moveTo(cx, cy - 9); g.lineTo(cx + 9, cy); g.lineTo(cx, cy + 9); g.lineTo(cx - 9, cy); g.closePath(); g.fill();
      }
      // central medallion
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.3;
      for (const [k, col] of [[1, cream], [0.85, indigo], [0.66, teal], [0.46, mustard], [0.24, rust]]) {
        g.fillStyle = col; g.beginPath(); g.moveTo(cx, cy - R * k); g.lineTo(cx + R * 1.7 * k, cy); g.lineTo(cx, cy + R * k); g.lineTo(cx - R * 1.7 * k, cy); g.closePath(); g.fill();
      }
      // weave and wear
      for (let i = 0; i < W * H / 14; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.1)' : 'rgba(255,240,220,0.06)'; g.fillRect(r() * W, r() * H, 2, 1); }
    });
  }
  function buildArena(w, d) {
    if (arenaSet) { scene.remove(arenaSet); }
    arenaSet = new T.Group(); scene.add(arenaSet);
    const RUG_T = 0.08;
    const top = std('#ffffff', 0.95, 0, { map: rugTex(w, d) }), side = std('#7a2e22', 0.95);
    const rug = mesh(new T.BoxGeometry(w, RUG_T, d), [side, side, top, side, side, side], 0, -RUG_T / 2, 0, arenaSet);
    rug.receiveShadow = true;
    // fringe on the short ends
    const per = Math.floor(d / 0.16), fr = new T.InstancedMesh(new T.BoxGeometry(0.07, 0.03, 0.7).translate(0, 0, 0.35), std('#eadcc0', 1), per * 2);
    const r = prng(88), m = new T.Matrix4(), q = new T.Quaternion();
    let k = 0;
    for (const sx of [-1, 1]) for (let i = 0; i < per; i++) {
      q.setFromEuler(new T.Euler(0, sx * PI / 2 + (r() - 0.5) * 0.5, 0));
      m.compose(new T.Vector3(sx * w / 2, -RUG_T + 0.02, -d / 2 + (i + 0.5) * d / per), q, new T.Vector3(1, 1, 0.7 + r() * 0.5));
      fr.setMatrixAt(k++, m);
    }
    arenaSet.add(fr);
    // the wall: skirting board and striped wallpaper behind the rug
    const wz = -d / 2 - 4.5;
    const skirtTex = canvasTex(64, 64, (g) => { g.fillStyle = '#efe6d4'; g.fillRect(0, 0, 64, 64); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 20, 64, 3); g.fillRect(0, 44, 64, 2); });
    mesh(new T.BoxGeometry(120, 2.2, 0.6), std('#ffffff', 0.55, 0, { map: skirtTex }), 0, 1.1 - RUG_T, wz, arenaSet).receiveShadow = true;
    const cap = mesh(new T.CylinderGeometry(0.35, 0.35, 120, 10, 1, false, 0, PI), std('#f2eadb', 0.5), 0, 2.2 - RUG_T, wz + 0.3, arenaSet); cap.rotation.z = PI / 2;
    const paper = canvasTex(128, 128, (g) => { g.fillStyle = '#e8d6b0'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#d8c094'; g.fillRect(0, 0, 40, 128); g.fillStyle = '#c9a874'; g.fillRect(56, 0, 6, 128); }, { repeat: [30, 4] });
    mesh(new T.PlaneGeometry(120, 30), std('#ffffff', 0.9, 0, { map: paper }), 0, 17, wz - 0.31, arenaSet).receiveShadow = true;
    // a wall socket with a plug in it
    const sock = mesh(new T.BoxGeometry(2.2, 2.2, 0.2), std('#f4efe6', 0.4), w / 2 - 2, 4.6, wz - 0.2, arenaSet);
    mesh(new T.BoxGeometry(0.9, 1.1, 0.7), std('#ee7a1c', 0.55), 0, 0, 0.4, sock);
    // the couch corner looming at the back left
    const cx = -w / 2 - 5;
    mesh(new T.BoxGeometry(16, 9, 9), std('#ffffff', 0.9, 0, { map: fabricTex('#2f5b58', 33, 256, 128, 16) }), cx - 4, 8.8, wz + 1.2, arenaSet);
    for (const [x, z] of [[cx + 2.5, wz + 5.0], [cx + 2.5, wz - 2.0]]) mesh(legGeo(), std('#5b3521', 0.42, 0, {}), x, -RUG_T, z, arenaSet).scale.y = 0.48;
    // lost things around the rug
    const coin = makeCoin('#b8693a', '#e9a679', '#6e3518', 1.2, false); coin.position.set(w / 2 + 2.6, -RUG_T, d / 2 - 1); arenaSet.add(coin);
    const cr = makeCrayon('#3f74c9'); cr.g.position.set(-w / 2 - 3, 0.5 - RUG_T, 2); cr.g.rotation.y = 1.2; arenaSet.add(cr.g);
    const btn = makeButton('#e8c44a', 0.75, true); btn.position.set(w / 2 + 2.2, -RUG_T, -d / 2 + 1.5); arenaSet.add(btn);
    shadows(arenaSet, true, true);
    // fluff bits (instanced, up to 80)
    const fg = cachedGeo('fluffBit', () => fuzzGeo(777, { r: 0.24, tufts: 50, wisps: 30, base: '#8f877d', mid: '#b3aa9e', tip: '#f2ece2', cheap }));
    fluffMesh = new T.InstancedMesh(fg, std('#ffffff', 1, 0, { vertexColors: true }), 80);
    fluffMesh.count = 0; fluffMesh.castShadow = true; fluffMesh.frustumCulled = false; arenaSet.add(fluffMesh);
    arenaSet.visible = mode === 'arena';
  }
  function updateFluff(t) {
    if (!fluffMesh) return;
    const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3();
    let i = 0;
    for (const f of fluffMap.values()) {
      if (i >= 80) break;
      const ph = (f.seed % 1000) / 159;
      e.set(0.2 * Math.sin(t * 1.3 + ph), t * 0.4 + ph, 0.2 * Math.cos(t * 1.1 + ph)); q.setFromEuler(e);
      p.set(f.x, 0.22 + 0.06 * Math.sin(t * 2.4 + ph), f.z);
      const sc = 1 + 0.08 * Math.sin(t * 3 + ph); s.set(sc, sc, sc);
      m.compose(p, q, s); fluffMesh.setMatrixAt(i++, m);
    }
    fluffMesh.count = i; fluffMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------
  // Figures: every figure side by side, for the outline check
  // ---------------------------------------------------------------------------------------
  function buildFigures() {
    if (figSet) return;
    figSet = new T.Group(); scene.add(figSet);
    figUpdaters = []; figLabels = [];
    const items = [];
    const add = (name, obj, x, z, face, labelDz, upd) => {
      obj.position.x = x; obj.position.z = z; obj.rotation.y = face || 0; figSet.add(obj);
      items.push({ name, x, z: z + (labelDz || 1.4) }); if (upd) figUpdaters.push(upd);
    };
    const looks = [
      { color: '#e8553e', hat: 'bottlecap', eyes: 'button', label: 'Dust bunny' },
      { color: '#3d9be9', hat: 'paperclip', eyes: 'googly', label: 'Antenna bunny' },
      { color: '#9b5de5', hat: 'ribbon', eyes: 'sequin', label: 'Bow bunny' },
    ];
    const rowB = 1.6, rowC = 5.4;
    looks.forEach((lk, i) => {
      const b = makeBunnyFigure('fig' + i, lk); b.pose.x = -8.6 + i * 3.0; b.pose.z = rowB; b.pose.face = 0.3 - i * 0.25; b.pose.scale = 1.5;
      figSet.add(b.root, b.floor); items.push({ name: lk.label, x: b.pose.x, z: rowB + 1.55 });
      figUpdaters.push((t) => poseBunny(b, t, true));
    });
    const dog = makeDog(); add('The Dog', dog.root, -8.2, -3.4, 0.75, 3.0, (t) => dog.update({ act: Math.max(0, Math.sin(t * 1.3)) > 0.9 ? 1 : 0 }, t));
    const cat = makeCat(); add('The Cat', cat.root, -2.2, -2.8, 1.0, 2.4, (t) => cat.update({ act: 0 }, t));
    const vac = makeVacuum(); add('The Vacuum', vac.root, 4.4, -3.6, -0.4, 2.7, (t) => vac.update({ act: 0.65 + 0.35 * Math.sin(t * 2) }, t));
    const sh = makeShiny(); add('Shiny Thing', sh.root, 10.0, -2.4, 0, 1.6, (t) => sh.update(t));
    const d = makeDie(); d.cube.position.y = 1.3; d.setFaces(6, (i) => [0, 2, 3, 4, 5, 1][i]); d.cube.quaternion.copy(d.restQ);
    add('Die', d.root, 0.6, rowB, 0, 1.55, (t) => { d.cube.position.y = 1.3 + 0.06 * Math.sin(t * 2); });
    const spaces = [['start', 'Start space'], ['blue', 'Blue space'], ['red', 'Red space'], ['item', 'Item space'], ['event', 'Event space']];
    spaces.forEach(([k, name], i) => { const s = makeSpace(k); s.scale.setScalar(1.3); shadows(s, true, true); add(name, s, -6.4 + i * 3.4, rowC, 0, 1.75); });
    shadows(figSet, true, true);
    // fixed camera that fits every figure under the HUD strip
    const pts = [];
    for (const it of items) { pts.push(new T.Vector3(it.x - 1.4, 0, it.z + 0.5)); pts.push(new T.Vector3(it.x + 1.4, 0, it.z + 0.5)); }
    pts.push(new T.Vector3(4.4, 7.4, -4.8), new T.Vector3(-9.5, 4.4, -2.5), new T.Vector3(11, 3.6, -2.4));
    cam.fig = { x: 0.8, z: 1.4, pitch: 0.66, yaw: 0 };
    cam.fig.dist = fitDistance(pts, cam.fig, 0.94, 0.98);
    figLabels = items.map((it) => ({ name: it.name, wx: it.x, wz: it.z }));
    figSet.visible = mode === 'figures';
  }

  // ---------------------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------------------
  function placeCamera(c, dist) {
    const cp = Math.cos(c.pitch);
    camera.position.set(c.x + Math.sin(c.yaw || 0) * cp * dist, Math.sin(c.pitch) * dist, c.z + Math.cos(c.yaw || 0) * cp * dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(c.x, 0, c.z);
  }
  // Smallest distance at which every point lands on screen below the HUD strip.
  function fitDistance(points, view, xLimit, bottomLimit) {
    let lo = 2, hi = 400;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2; placeCamera(view, mid); camera.updateMatrixWorld();
      let ok = true;
      for (const p of points) {
        V3.copy(p).project(camera);
        if (Math.abs(V3.x) > xLimit || V3.y > 1 - 2 * HUD_TOP - 0.02 || V3.y < -bottomLimit || V3.z > 1) { ok = false; break; }
      }
      if (ok) hi = mid; else lo = mid;
    }
    return hi;
  }
  function setupProjection() {
    camera.aspect = cssW / cssH;
    // shift the image down so the look point sits in the middle of the space below the HUD strip
    camera.setViewOffset(1000 * camera.aspect, 1000, 0, -1000 * HUD_TOP * 0.5, 1000 * camera.aspect, 1000);
    camera.updateProjectionMatrix();
    const pts = [[-16, -10], [16, -10], [-16, 10], [16, 10]].map(([x, z]) => new T.Vector3(x, 0, z));
    cam.D1 = fitDistance(pts, { x: 0, z: 0, pitch: BOARD_PITCH, yaw: 0 }, 0.99, 0.99);
    if (cam.fig) {
      figSet && (cam.fig.dist = null);
      const keep = figSet; figSet = null; if (keep) { scene.remove(keep); } buildFigures();
    }
    PSCALE.value = (cssH * pixelRatio) / (2 * Math.tan(FOV * PI / 360));
  }
  function updateCamera(t, dt) {
    const c = cam.cur;
    let goal;
    if (mode === 'figures' && cam.fig) {
      placeCamera(cam.fig, cam.fig.dist);
    } else {
      if (mode === 'title') {
        goal = { x: 3.5 * Math.sin(t * 0.05), z: 0.5 + 2 * Math.sin(t * 0.037), zoom: 1.5 + 0.15 * Math.sin(t * 0.031), yaw: 0.3 * Math.sin(t * 0.041), pitch: 0.7 + 0.06 * Math.sin(t * 0.029) };
      } else {
        const z = Math.max(0.2, num(cam.goal.zoom, 1));
        goal = { x: num(cam.goal.x, 0), z: num(cam.goal.z, 0), zoom: z, yaw: 0, pitch: BOARD_PITCH - CLOSE_PITCH_DROP * clamp((z - 1) / 1.6, 0, 1) };
      }
      const k = 1 - Math.exp(-CAM_RATE * dt);
      c.x = lerp(c.x, goal.x, k); c.z = lerp(c.z, goal.z, k);
      c.zoom = Math.exp(lerp(Math.log(c.zoom), Math.log(goal.zoom), k));
      c.yaw = lerp(c.yaw, goal.yaw, k); c.pitch = lerp(c.pitch, goal.pitch, k);
      placeCamera(c, cam.D1 / Math.pow(c.zoom, ZOOM_POW));
    }
    // trauma shake: offset and roll from summed sines, strength trauma squared
    trauma = Math.max(0, trauma - TRAUMA_DECAY * dt);
    if (trauma > 0) {
      const s = trauma * trauma, amp = camera.position.y * 0.025;
      V.set(1, 0, 0).applyQuaternion(camera.quaternion); V2.set(0, 1, 0).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(V, amp * s * (Math.sin(t * 41) * 0.6 + Math.sin(t * 23.7) * 0.4));
      camera.position.addScaledVector(V2, amp * s * (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 19.3) * 0.4));
      camera.rotateZ(0.035 * s * Math.sin(t * 29));
    }
    camera.updateMatrixWorld();
  }

  // ---------------------------------------------------------------------------------------
  // Mode, update, render
  // ---------------------------------------------------------------------------------------
  function storeKey() { return mode === 'arena' ? 'arena' : mode === 'title' ? 'title' : 'board'; }
  function applyMode() {
    if (!scene) return;
    houseSet.visible = mode !== 'arena';
    boardSet.visible = mode === 'board' || mode === 'title';
    if (arenaSet) arenaSet.visible = mode === 'arena';
    if (figSet) figSet.visible = mode === 'figures';
    liveSet.visible = mode !== 'figures';
    floorMesh.position.y = mode === 'arena' ? -0.08 : 0;
    beamGroup.visible = true;
  }
  function ensureHazard(kind) {
    if (!scene) return null;
    if (!hazards[kind]) {
      const h = kind === 'dog' ? makeDog() : kind === 'cat' ? makeCat() : kind === 'vacuum' ? makeVacuum() : null;
      if (!h) return null;
      hazards[kind] = h; liveSet.add(h.root);
    }
    return hazards[kind];
  }
  function updateLive(t, dt) {
    const showB = mode === 'board' || mode === 'title' || mode === 'arena';
    for (const b of bunnies.values()) poseBunny(b, t, showB);
    const st = stores[storeKey()];
    for (const kind of ['dog', 'cat', 'vacuum']) {
      const P = st[kind];
      if (!P || P.visible === false || mode === 'figures') { if (hazards[kind]) hazards[kind].root.visible = false; continue; }
      const h = ensureHazard(kind); if (!h) continue;
      h.root.visible = true;
      h.root.position.set(num(P.x, 0), 0, num(P.z, 0)); h.root.rotation.y = num(P.face, 0); h.root.scale.setScalar(Math.max(0.05, num(P.scale, 1)));
      h.update(P, t);
      if (kind === 'vacuum' && h.act > 0.25 && dt > 0) { // dust streaming into the mouth
        suckEmit += dt * 40 * h.act;
        while (suckEmit > 1) {
          suckEmit -= 1;
          const a = (fx() - 0.5) * 2.2 + h.root.rotation.y, rr = 2 + fx() * 3.5;
          spawn(normLayer, { x: h.mouthWorld.x + Math.sin(a) * rr, y: 0.2 + fx() * 0.8, z: h.mouthWorld.z + Math.cos(a) * rr, vx: 0, vy: 0, vz: 0, target: h.mouthWorld, pull: 7 + fx() * 5, life: 0.9, size: 0.25 + fx() * 0.3, grow: -0.5, c: rgb('#cfc4b2'), a: 0.75, shape: 0 });
        }
      }
    }
    // the Shiny Thing
    const sp = st.shiny;
    if (shinyRec) {
      const vis = !!sp && sp.visible !== false && (mode === 'board' || mode === 'title');
      shinyRec.root.visible = vis;
      if (vis) {
        const x = num(sp.x, 0), z = num(sp.z, 0);
        shinyRec.root.position.set(x, groundAt(x, z), z); shinyRec.update(t);
        shinyEmit += dt * 7;
        while (shinyEmit > 1) {
          shinyEmit -= 1;
          const a = fx() * TAU, rr = 0.3 + fx() * 0.7;
          spawn(addLayer, { x: x + Math.cos(a) * rr, y: 1.2 + fx() * 1.2, z: z + Math.sin(a) * rr, vx: 0, vy: 0.3, vz: 0, life: 0.6 + fx() * 0.5, size: 0.35 + fx() * 0.35, c: fx() < 0.5 ? rgb('#ffffff') : rgb('#9ff6ff'), a: 1, shape: 1, fade: 1 });
        }
      }
    }
    // the die
    if (dieRec) {
      const vis = mode === 'board' && diePose.visible;
      dieRec.root.visible = vis;
      if (vis) {
        const x = num(diePose.x, 0), y = num(diePose.y, 2.6), z = num(diePose.z, 0), v = clamp(Math.round(num(diePose.value, 1)), 1, 10);
        dieRec.root.position.set(x, 0, z);
        if (diePose.rolling) {
          dieStopAt = null;
          const f = Math.floor(t * 14);
          dieRec.setFaces(1 + (f % 6), (i) => 1 + ((f + i * 3) % 6));
          dieRec.cube.rotation.set(t * 11.3, t * 7.7, t * 9.1);
          dieRec.cube.position.y = y + Math.abs(Math.sin(t * 13)) * 0.35;
        } else {
          if (dieStopAt == null) dieStopAt = t;
          const since = t - dieStopAt;
          dieRec.setFaces(v, (i) => 1 + ((v + i * 2) % 6));
          dieRec.cube.quaternion.slerp(dieRec.restQ, 1 - Math.exp(-16 * dt));
          if (since > 0.6) dieRec.cube.quaternion.copy(dieRec.restQ);
          const pop = since < 0.35 ? Math.sin(since / 0.35 * PI) * 0.25 : 0;
          dieRec.cube.position.y = y + pop + 0.05 * Math.sin(t * 2.2);
          const s = since < 0.25 ? 1 + 0.25 * Math.sin(since / 0.25 * PI) : 1;
          dieRec.cube.scale.setScalar(1.3 * s);
        }
        const k = 1 / (1 + y * 0.25); dieRec.blob.scale.set(k, 1, k); dieRec.blobMat.opacity = 0.6 * k;
      }
    }
    updateWarn(t);
    updateFluff(t);
  }

  // ---------------------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------------------
  const Art = {
    /**
     * Create the WebGL renderer on canvasEl and build the shared house set.
     * @param {HTMLCanvasElement} canvasEl the 3D canvas
     * @param {{cheap?: boolean}} [opts] cheap: antialias off, pixel ratio 0.5, no shadows
     */
    init(canvasEl, opts) {
      if (renderer || !canvasEl) return;
      cheap = !!(opts && opts.cheap);
      try {
        renderer = new T.WebGLRenderer({ canvas: canvasEl, antialias: !cheap, powerPreference: 'high-performance' });
      } catch (err) { renderer = null; console.warn('Art: WebGL unavailable', err); return; }
      pixelRatio = cheap ? 0.5 : Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pixelRatio);
      renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = !cheap; renderer.shadowMap.type = T.PCFShadowMap;
      aniso = Math.min(cheap ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
      scene = new T.Scene();
      scene.background = new T.Color(0x140f0c);
      scene.fog = new T.Fog(0x1a130f, 70, 150);
      camera = new T.PerspectiveCamera(FOV, 16 / 9, 0.5, 400);
      // soft image-based light so metals (coins, caps, thimble, chrome) have something to reflect
      const pm = new T.PMREMGenerator(renderer), env = new T.Scene();
      env.add(new T.Mesh(new T.BoxGeometry(10, 10, 10), new T.MeshBasicMaterial({ color: new T.Color(0.16, 0.11, 0.08), side: T.BackSide })));
      const panel = (x, y, z, w, h, c) => { const p = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: c, side: T.DoubleSide })); p.position.set(x, y, z); p.lookAt(0, 0, 0); env.add(p); };
      panel(3.5, 2.5, 3.5, 5, 2.5, new T.Color(5, 3.4, 1.8));
      panel(-4, 3, -3, 3, 3, new T.Color(0.5, 0.7, 1.3));
      panel(0, 4.9, 0, 8, 8, new T.Color(0.9, 0.75, 0.6));
      scene.environment = pm.fromScene(env, 0.04).texture; scene.environmentIntensity = 0.55;
      pm.dispose();
      fuzzMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, color: 0xffffff });
      fuzzOutMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, color: 0x7d7f88 });
      buildShared(); buildHouse();
      boardSet = new T.Group(); scene.add(boardSet);
      liveSet = new T.Group(); scene.add(liveSet);
      shinyRec = makeShiny(); shinyRec.root.visible = false; liveSet.add(shinyRec.root);
      dieRec = makeDie(); dieRec.root.visible = false; liveSet.add(dieRec.root);
      // title defaults: something looming in the drift shot (callers may re-pose in title mode)
      stores.title.vacuum = stores.title.vacuum || { x: 9.5, z: -4.6, face: -0.55, act: 0 };
      stores.title.dog = stores.title.dog || { x: -8, z: -3.6, face: 0.9, act: 0 };
      Art.resize(cssW, cssH);
      if (pendingBoard) { const b = pendingBoard; pendingBoard = null; buildBoardImpl(b); }
      if (pendingArena) { const a = pendingArena; pendingArena = null; buildArena(a.w, a.d); }
      for (const [id, look] of pendingLooks) Art.addBunny(id, look);
      pendingLooks.clear();
      applyMode();
    },

    /**
     * Size the drawing buffer to the canvas's CSS size (always 16:9); the canvas style is left alone.
     * @param {number} w css px wide
     * @param {number} h css px tall
     */
    resize(w, h) {
      cssW = Math.max(16, num(w, cssW)); cssH = Math.max(9, num(h, cssH));
      if (!renderer) return;
      renderer.setSize(cssW, cssH, false);
      setupProjection();
    },

    /**
     * Choose the set shown: 'title' | 'board' | 'arena' | 'figures'. Unknown modes are ignored.
     * @param {string} m
     */
    setMode(m) {
      if (!['title', 'board', 'arena', 'figures'].includes(m)) return;
      mode = m;
      if (m === 'figures' && scene) buildFigures();
      applyMode();
    },

    /**
     * Build the spaces, crumb paths and set dressing for a board (BOARDS.*). Call once per board.
     * @param {{nodes: Array<{id, x, z, kind, next}>}} b
     */
    buildBoard(b) { buildBoardImpl(b); },

    /**
     * Add (or replace) a bunny. look: {color, hat, eyes, name}.
     * @param {number|string} id
     * @param {{color?: string, hat?: string, eyes?: string, name?: string}} look
     */
    addBunny(id, look) {
      if (id == null) return;
      if (!scene) { pendingLooks.set(id, look || {}); return; }
      const old = bunnies.get(id);
      const b = makeBunnyFigure(id, look || {});
      if (old) { Object.assign(b.pose, old.pose); liveSet.remove(old.root, old.floor); }
      bunnies.set(id, b); liveSet.add(b.root, b.floor);
    },

    /** Remove every bunny. */
    removeBunnies() {
      for (const b of bunnies.values()) liveSet.remove(b.root, b.floor);
      bunnies.clear(); pendingLooks.clear();
    },

    /**
     * Merge pose keys into a bunny: {x, z, y, scale, face, squash, visible, spin, turn, out}.
     * Unknown ids are ignored.
     */
    bunny(id, pose) {
      const b = bunnies.get(id);
      if (!b || !pose || typeof pose !== 'object') return;
      Object.assign(b.pose, pose);
    },

    /**
     * Pose a hazard: kind 'dog' | 'cat' | 'vacuum'; pose {x, z, face, visible, act 0..1, scale}.
     * Poses are kept per set (board, title, arena), so the board's Dog does not wander into the arena.
     */
    hazard(kind, pose) {
      if (!['dog', 'cat', 'vacuum'].includes(kind) || !pose || typeof pose !== 'object') return;
      const st = stores[storeKey()];
      st[kind] = Object.assign(st[kind] || { x: 0, z: 0, face: 0, act: 0, scale: 1, visible: true }, pose);
    },

    /** Place the Shiny Thing: {x, z, visible}. */
    shiny(pose) {
      if (!pose || typeof pose !== 'object') return;
      const st = stores[storeKey()];
      st.shiny = Object.assign(st.shiny || { x: 0, z: 0, visible: true }, pose);
    },

    /** Hazard stripes on these node ids (the Vacuum sweeps there next); [] clears. */
    warn(ids) {
      warnIds = new Set(Array.isArray(ids) ? ids : []);
      applyWarn();
    },

    /** The die: {visible, value 1..10, rolling, x, y, z}. Tumbles while rolling, shows value when stopped. */
    die(pose) {
      if (!pose || typeof pose !== 'object') return;
      Object.assign(diePose, pose);
    },

    /**
     * Ease the camera to {x, z, zoom}: zoom 1 frames the whole board under the HUD strip,
     * ~2.6 is close on one bunny. Extra optional key: snap: true jumps there at once.
     */
    camera(view) {
      if (!view || typeof view !== 'object') return;
      if (isFinite(view.x)) cam.goal.x = view.x;
      if (isFinite(view.z)) cam.goal.z = view.z;
      if (isFinite(view.zoom) && view.zoom > 0) cam.goal.zoom = view.zoom;
      if (view.snap) { cam.cur.x = cam.goal.x; cam.cur.z = cam.goal.z; cam.cur.zoom = cam.goal.zoom; }
    },

    /** Arena mode: a w x d rug centred on the origin with the house around it. Switches to 'arena'. */
    arena(spec) {
      const w = clamp(num(spec && spec.w, 26), 4, 80), d = clamp(num(spec && spec.d, 15), 4, 60);
      arenaSize = { w, d };
      fluffMap.clear();
      if (scene) buildArena(w, d); else pendingArena = arenaSize;
      Art.camera({ x: 0, z: 0.6, zoom: Math.min(1.25, Math.min(32 / (w + 3), 20 / (d + 3))) });
      Art.setMode('arena');
    },

    /** Arena fluff bits: [{id, x, z}]; ids not in the list are removed. */
    fluff(list) {
      const keep = new Set();
      for (const f of Array.isArray(list) ? list : []) {
        if (!f || f.id == null) continue;
        keep.add(f.id);
        const cur = fluffMap.get(f.id) || { seed: hashStr(f.id) };
        cur.x = num(f.x, 0); cur.z = num(f.z, 0); fluffMap.set(f.id, cur);
      }
      for (const id of [...fluffMap.keys()]) if (!keep.has(id)) fluffMap.delete(id);
    },

    /** Add camera trauma 0..1; it decays on its own (shake strength is trauma squared). */
    shake(amount) { trauma = clamp(trauma + num(amount, 0), 0, 1); },

    /** A particle puff at (x, z): 'change' | 'shiny' | 'fluff' | 'dust'. Unknown kinds give 'dust'. */
    burst(x, z, kind) {
      if (!addLayer) return;
      x = num(x, 0); z = num(z, 0);
      const ring = (n, f) => { for (let i = 0; i < n; i++) f(i, (i / n) * TAU + fx() * 0.4); };
      if (kind === 'change') {
        ring(14, (i, a) => spawn(addLayer, { x, y: 0.7, z, vx: Math.cos(a) * (1.5 + fx() * 2), vy: 5 + fx() * 3, vz: Math.sin(a) * (1.5 + fx() * 2), g: 16, bounce: 0.35, life: 1.0 + fx() * 0.3, size: 0.42, c: rgb('#ffcf4a'), a: 1, shape: 2, fade: 3 }));
        ring(8, (i, a) => spawn(addLayer, { x, y: 1, z, vx: Math.cos(a) * 2, vy: 2.5, vz: Math.sin(a) * 2, drag: 3, life: 0.5, size: 0.5, c: rgb('#fff2b0'), a: 1, shape: 1 }));
      } else if (kind === 'shiny') {
        ring(26, (i, a) => spawn(addLayer, { x, y: 1.2, z, vx: Math.cos(a) * (3 + fx() * 3), vy: 1 + fx() * 4, vz: Math.sin(a) * (3 + fx() * 3), g: 2, drag: 2, life: 1.0 + fx() * 0.5, size: 0.55 + fx() * 0.4, c: [rgb('#ffffff'), rgb('#8ff4ff'), rgb('#ffb3e6')][i % 3], a: 1, shape: 1, twinkle: true, ph: fx() * 6 }));
        spawn(addLayer, { x, y: 1.4, z, vx: 0, vy: 0, vz: 0, life: 0.45, size: 3.5, grow: 0.6, c: rgb('#bff8ff'), a: 0.8, shape: 0 });
      } else if (kind === 'fluff') {
        ring(12, (i, a) => spawn(normLayer, { x, y: 0.5, z, vx: Math.cos(a) * (1.5 + fx() * 1.5), vy: 1 + fx() * 1.5, vz: Math.sin(a) * (1.5 + fx() * 1.5), drag: 2.5, g: 1, life: 0.8 + fx() * 0.3, size: 0.45 + fx() * 0.3, grow: 0.8, c: rgb('#bfb6aa'), a: 0.9, shape: 0 }));
      } else {
        ring(16, (i, a) => spawn(normLayer, { x: x + Math.cos(a) * 0.3, y: 0.3, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * (2 + fx() * 1.5), vy: 0.6 + fx() * 0.8, vz: Math.sin(a) * (2 + fx() * 1.5), drag: 3, life: 0.9 + fx() * 0.3, size: 0.8 + fx() * 0.5, grow: 1.2, c: rgb('#d8c8a8'), a: 0.7, shape: 0 }));
      }
    },

    /**
     * Draw one frame. t is the game's visual time in seconds (never the real clock); all
     * animation and camera easing read it.
     * @param {number} t
     */
    render(t) {
      if (!renderer) return;
      t = num(t, lastT == null ? 0 : lastT);
      let dt = lastT == null ? 0 : t - lastT;
      if (!(dt > 0)) dt = 0; if (dt > 0.1) dt = 0.1;
      lastT = t; visT = t;
      updateCamera(t, dt);
      updateLive(t, dt);
      if (mode === 'figures') for (const f of figUpdaters) f(t);
      updateMotes(t);
      stepLayer(addLayer, dt); stepLayer(normLayer, dt);
      renderer.render(scene, camera);
    },

    /**
     * World point to HUD pixels (1280x720 logical) for name tags.
     * @returns {{x: number, y: number, visible: boolean}}
     */
    project(x, y, z) {
      if (!camera) return { x: 0, y: 0, visible: false };
      camera.updateMatrixWorld();
      V3.set(num(x, 0), num(y, 0), num(z, 0)).project(camera);
      const vis = V3.z > -1 && V3.z < 1 && Math.abs(V3.x) <= 1.05 && Math.abs(V3.y) <= 1.05;
      return { x: (V3.x + 1) / 2 * HUD_W, y: (1 - V3.y) / 2 * HUD_H, visible: vis };
    },

    /**
     * Figures mode: every figure side by side (bunnies, the Dog, the Cat, the Vacuum, the Shiny
     * Thing, the die, one space of each kind). Returns HUD label spots under each: [{name, x, y}].
     */
    figures() {
      Art.setMode('figures');
      if (!scene || !cam.fig) return [];
      placeCamera(cam.fig, cam.fig.dist); camera.updateMatrixWorld();
      return figLabels.map((l) => { const p = Art.project(l.wx, 0, l.wz); return { name: l.name, x: p.x, y: p.y }; });
    },
  };
  // Debug handle for checks (not part of the contract).
  Object.defineProperty(Art, '_debug', { get: () => ({ renderer, scene, camera, visT }) });

  window.Art = Art;
})();
