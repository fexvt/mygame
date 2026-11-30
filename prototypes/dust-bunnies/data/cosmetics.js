// PROTOTYPE - NOT FOR PRODUCTION
// Lost-and-Found cosmetics: lost things bunnies find and wear. Data so mods can add more later.
// unlocked: true = owned from the start; the rest are found (one per finished match, in order).
window.COSMETICS = {
  colors: [ // one unique colour ring per seat
    { id: 'tomato',  name: 'Tomato',  hex: '#e8553e' },
    { id: 'sky',     name: 'Sky',     hex: '#3d9be9' },
    { id: 'lime',    name: 'Lime',    hex: '#7cc443' },
    { id: 'sun',     name: 'Sun',     hex: '#f2bf27' },
    { id: 'plum',    name: 'Plum',    hex: '#9b5de5' },
    { id: 'coral',   name: 'Coral',   hex: '#ff8fab' },
    { id: 'teal',    name: 'Teal',    hex: '#1fb5a8' },
    { id: 'tangelo', name: 'Tangelo', hex: '#ff8c1a' },
  ],
  hats: [
    { id: 'none',      name: 'Bare fluff',     unlocked: true },
    { id: 'bottlecap', name: 'Bottle-Cap Hat', unlocked: true },
    { id: 'thimble',   name: 'Thimble Helm',   unlocked: false },
    { id: 'acorn',     name: 'Acorn Cap',      unlocked: false },
    { id: 'paperclip', name: 'Paperclip Antenna', unlocked: false },
    { id: 'ribbon',    name: 'Gift-Ribbon Bow', unlocked: false },
  ],
  eyes: [
    { id: 'button', name: 'Button Eyes',  unlocked: true },
    { id: 'bead',   name: 'Bead Eyes',    unlocked: true },
    { id: 'googly', name: 'Googly Eyes',  unlocked: false },
    { id: 'sequin', name: 'Sequin Eyes',  unlocked: false },
  ],
  names: ['Fluff', 'Pip', 'Lint', 'Mote', 'Tuft', 'Wisp', 'Crumb', 'Nib'],
};
