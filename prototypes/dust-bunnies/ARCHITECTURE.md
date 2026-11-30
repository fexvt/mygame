<!-- PROTOTYPE - NOT FOR PRODUCTION -->
# Dust Bunnies: how the prototype's files fit together

The game is a browser one-shot: plain `<script>` files (no modules, no bundler) sharing globals.
The brief is `brief.md`. Every tuning number is in `config.js`, read live as `tune.<name>`.

## Load order (index.html)

```
vendor/three.js            -> global THREE (three.js r18x, bundled)
config.js                  -> window.CONFIG
data/board-under-the-couch.js -> window.BOARDS.underTheCouch
data/cosmetics.js          -> window.COSMETICS
data/items.js              -> window.ITEMS            (board-game owner writes it)
art.js                     -> window.Art              (technical artist)
board-game.js              -> window.BoardGame        (board programmer)
vacuum-run.js              -> window.VacuumRun        (minigame programmer)
<inline script in index.html> -> loop, scenes, input, audio, HUD frame, match setup (integrator)
```

Files only **define** objects when loaded. They touch the shared globals below only when their
functions are called (the inline script is loaded last, but runs everything).

## Shared globals (defined by index.html's inline script)

| Name | What |
|---|---|
| `tune.<key>` | live value of `CONFIG.<key>.value` |
| `rng()` | seeded random in [0,1). **All gameplay randomness.** Never `Math.random` in gameplay. Art uses its own local PRNG for visuals and never calls `rng()` |
| `STEP` | fixed step, 1/60 s. `update(dt)` always receives `dt === STEP` |
| `W`, `H` | logical HUD size, 1280 x 720 |
| `ctx` | the 2D HUD canvas context, already scaled to 1280x720 logical pixels, transparent, drawn over the 3D canvas |
| `FONT` | HUD font family string |
| `text(s, x, y, size, color, align='center')` | draws HUD text (baseline middle) |
| `panel(x, y, w, h, alpha=0.82)` | draws the HUD's standard rounded "felt scrap" panel |
| `pressed(code)` | true for the one step after key `code` (a `KeyboardEvent.code`) went down |
| `down` | `Set` of key codes held now |
| `tone(freq, dur, type='square', vol=0.3)` | a Web Audio blip; muted handled for you |
| `events` | array; push `{type, ...}` for anything worth logging (`buy`, `hazard`, `item`, `minigame`) |
| `KEYSETS` | `[ {up,down,left,right,act,name} x4 ]`: P1 Arrows+Space, P2 WASD+E, P3 IJKL+U, P4 Numpad 8/4/5/6+0 |
| `match` | the current match (below) |

## The match object (created by index.html)

```js
match = {
  board: BOARDS.underTheCouch,
  round: 1,                       // 1-based
  rounds: tune.rounds,
  players: [{
    id: 0,                        // index into players
    name: 'Pip', color: '#e8553e', hat: 'bottlecap', eyes: 'button',
    human: true, keys: KEYSETS[0],// keys is null for a bot
    change: tune.startChange,     // Couch Change
    shinys: 0,
    node: board.start,            // board node id the bunny stands on
    items: [],                    // item ids from ITEMS, at most tune.maxItems
    protect: {},                  // BoardGame's own per-bunny flags (e.g. {vacuum: true} from Sticky Tape)
  }],
  order: [0, 1, 2, 3],            // this round's turn order (round 1: seat order; later: last minigame's places)
  shinyNode: null,                // set by BoardGame.setupMatch
  hazards: {},                    // owned by BoardGame: e.g. { dog:{node}, cat:{node}, vacuum:{warn:[ids]} }
  lastPlaces: null,               // ids in place order from the last minigame
}
```

index.html owns: creating `match`, the round intro, calling the board phase then the minigame,
paying out by place (`pay1..pay4`, `payRest`), setting `match.order = places` (winner rolls first),
advancing `round`, and the final results (most Shinys, ties to most change). Bunny size: index
does not touch it; whoever poses a bunny uses `scale = 1 + tune.growPerShiny * shinys`.

## Module contracts

### `Art` (art.js) — the 3D world and every figure

Look (from the brief): tiny-world 3D macro view of a real house. Giant furniture, warm
afternoon light, dust motes floating in sunbeams. Bunnies are soft fuzzy fluffballs, each with a
clear colour ring and (HUD-drawn) name tag. Hazards loom huge; the Vacuum is loud and
terrifying. Every figure drawn: no emoji, no plain spheres. Camera: angled top-down over the
board, zooming to the bunny whose turn it is.

World units: x right, y up, floor at y = 0, **+z toward the camera** (bottom of the screen).
The board spans about x -15..15, z -8.5..8.5; spaces are 2.9 apart. A bunny at scale 1 is about
1.1 units wide. Dog ~3 units tall at the shoulder, Cat ~2.2, Vacuum ~6 tall.

```js
Art.init(canvasEl, { cheap })   // WebGLRenderer on canvasEl. cheap: antialias off, pixel ratio 0.5, no shadows
Art.resize(cssW, cssH)          // css px of the canvas (always 16:9); sets the drawing buffer
Art.setMode(mode)               // 'title' | 'board' | 'arena' | 'figures'  (what set is shown)
Art.buildBoard(board)           // builds the house set + one space per node (by node.kind); call once per board
Art.addBunny(id, look)          // look {color, hat, eyes, name}; calling again replaces that bunny
Art.removeBunnies()             // removes every bunny
Art.bunny(id, pose)             // merges into the bunny's pose:
                                //   {x, z, y=0 (hop height), scale=1, face=0 (radians about y; 0 faces +z),
                                //    squash=0 (-1 flat .. +1 tall), visible=true, spin=0 (radians, tumbling),
                                //    turn=false (ring glows: it's this bunny's turn), out=false (greyed: out of a minigame)}
Art.hazard(kind, pose)          // kind 'dog'|'cat'|'vacuum'; pose {x, z, face, visible, act 0..1 (bark / pounce / roar+suck), scale=1}
Art.shiny(pose)                 // {x, z, visible}: the Shiny Thing, glinting, on its space
Art.warn(nodeIds)               // stripes on these board spaces (Vacuum sweeps there next round); [] clears
Art.die(pose)                   // {visible, value, rolling, x, y, z}: a die (a sugar cube with dots); tumbles while rolling
Art.camera(view)                // {x, z, zoom}: zoom 1 = whole board, ~2.6 = close on one bunny; eases there smoothly
Art.arena({ w, d })             // arena mode: a rug of w x d units centred on the origin, with the house around it
Art.fluff(list)                 // arena: [{id, x, z}] fluff bits to draw; ids not in the list are removed
Art.shake(amount)               // add camera trauma 0..1 (decays on its own)
Art.burst(x, z, kind)           // particle puff: 'change' | 'shiny' | 'fluff' | 'dust'
Art.render(t)                   // draw; t = game visual time in seconds (never the real clock)
Art.project(x, y, z)            // -> {x, y, visible} in 1280x720 HUD pixels (for name tags)
Art.figures()                   // figures mode: every figure side by side; returns [{name, x, y}] HUD label spots
```

`Art` must never throw on an unknown id or before `buildBoard`; it ignores what it can't draw.

### `BoardGame` (board-game.js) — one-at-a-time turns, Couch Change, Shinys, hazards, items

```js
BoardGame.setupMatch(match)     // once per match: shinyNode, hazards' first nodes
BoardGame.startRound(match)     // start this round's board phase (Art.setMode('board'))
BoardGame.update(dt)            // every step while the board phase runs; drives Art each step
BoardGame.drawHud(ctx)          // prompts, the die result, messages, name tags; NOT the scoreboard strip
BoardGame.done                  // true once every bunny has taken its turn and the hazards have acted
```

HUD regions: index draws the scoreboard strip at the top (y 0..86). BoardGame owns the rest of
the screen during the board phase: a bottom prompt bar (y 600..720), centre messages, and name
tags above bunnies (`Art.project`).

### `VacuumRun` (vacuum-run.js) — the all-player minigame

```js
VacuumRun.start(match)          // Art.setMode('arena'), place every bunny, the vacuum; intro + countdown
VacuumRun.update(dt)
VacuumRun.drawHud(ctx)          // owns the whole screen during the minigame
VacuumRun.done                  // true when its results screen has been shown
VacuumRun.places                // player ids, 1st place first
```

Humans move with their `keys` (up/down/left/right) and dash with `keys.act`. Bots steer
themselves at `tune.botSkill`.

## Rules every file keeps

- Every number a designer would tune is in `config.js`; new ones are reported to the integrator
  (don't edit config.js from a module file: name the key, value, min, max, step and unit).
- Game logic runs on the fixed step `dt`, never on timers or the real clock.
- No emoji and no font symbols as art; every figure is drawn in three.js or on the HUD canvas.
- Each file starts with `// PROTOTYPE - NOT FOR PRODUCTION`.
