// PROTOTYPE - NOT FOR PRODUCTION
// Items: sabotage and hazard counters. Data so mods can add more later (brief.md: "Sabotage
// items" and "House hazards ... each with a counter item").
// Fields:
//   id      stable id stored in player.items
//   name    shown on the HUD
//   desc    one short line; {key} is filled from the live tuning (board-game.js knobs or CONFIG)
//   kind    the effect board-game.js runs:
//             'sneeze'  blow a chosen rival back {sneezeBack} spaces (target: true = pick a rival)
//             'dice'    roll {crumbDice} dice this turn
//             'counter' protect the user from the hazard named in `counters` this round; the Dog
//                       and the Cat also run off at once to the leading rival
//   counters 'dog' | 'cat' | 'vacuum' (counter items only; they are not handed out when hazards are off)
//   color   the icon's main colour on the HUD
window.ITEMS = [
  { id: 'bigSneeze',    name: 'Big Sneeze',    desc: 'Blow a rival back {sneezeBack} spaces',  kind: 'sneeze',  target: true, color: '#e8f3ff' },
  { id: 'crumbTrail',   name: 'Crumb Trail',   desc: 'Roll {crumbDice} dice this turn',        kind: 'dice',    color: '#d89b52' },
  { id: 'tennisBall',   name: 'Tennis Ball',   desc: 'The Dog chases it to the leader, not you', kind: 'counter', counters: 'dog',    color: '#d7f03c' },
  { id: 'laserPointer', name: 'Laser Pointer', desc: 'The Cat chases the dot onto the leader', kind: 'counter', counters: 'cat',    color: '#ff3b3b' },
  { id: 'stickyTape',   name: 'Sticky Tape',   desc: 'The Vacuum cannot take you this round',  kind: 'counter', counters: 'vacuum', color: '#e9d8a6' },
];
