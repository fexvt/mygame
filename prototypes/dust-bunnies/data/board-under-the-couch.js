// PROTOTYPE - NOT FOR PRODUCTION
// Board data: Under the Couch. Boards are data files so mods can add more later.
// World units: x right, y up, floor at y=0; +z points toward the camera (bottom of the screen), -z away.
// Spaces run counter-clockwise; node 7 is a junction: next[0] stays on the loop, next[1] takes
// the shortcut through the dark middle under the couch (more red and event spaces, shorter way round).
// kind: start | blue (+change) | red (-change) | item (get an item) | event (a Lost-and-Found event)
window.BOARDS = window.BOARDS || {};
window.BOARDS.underTheCouch = {
  name: "Under the Couch",
  start: 0,
  junctions: [7],
  shinySpots: [1, 2, 4, 6, 8, 10, 11, 13, 15, 17, 18, 20, 22, 24, 26, 27, 29, 30, 34],
  nodes: [
    { id: 0, x: 15, z: 0, kind: "start", next: [1] },
    { id: 1, x: 15, z: 2.9, kind: "blue", next: [2] },
    { id: 2, x: 14.79, z: 5.79, kind: "blue", next: [3] },
    { id: 3, x: 12.98, z: 7.98, kind: "item", next: [4] },
    { id: 4, x: 10.17, z: 8.5, kind: "blue", next: [5] },
    { id: 5, x: 7.26, z: 8.5, kind: "red", next: [6] },
    { id: 6, x: 4.36, z: 8.5, kind: "blue", next: [7] },
    { id: 7, x: 1.45, z: 8.5, kind: "event", next: [8, 30] },
    { id: 8, x: -1.45, z: 8.5, kind: "blue", next: [9] },
    { id: 9, x: -4.36, z: 8.5, kind: "item", next: [10] },
    { id: 10, x: -7.26, z: 8.5, kind: "blue", next: [11] },
    { id: 11, x: -10.17, z: 8.5, kind: "blue", next: [12] },
    { id: 12, x: -12.98, z: 7.98, kind: "red", next: [13] },
    { id: 13, x: -14.79, z: 5.79, kind: "blue", next: [14] },
    { id: 14, x: -15, z: 2.9, kind: "event", next: [15] },
    { id: 15, x: -15, z: 0, kind: "blue", next: [16] },
    { id: 16, x: -15, z: -2.9, kind: "item", next: [17] },
    { id: 17, x: -14.79, z: -5.79, kind: "blue", next: [18] },
    { id: 18, x: -12.98, z: -7.98, kind: "blue", next: [19] },
    { id: 19, x: -10.17, z: -8.5, kind: "red", next: [20] },
    { id: 20, x: -7.26, z: -8.5, kind: "blue", next: [21] },
    { id: 21, x: -4.36, z: -8.5, kind: "event", next: [22] },
    { id: 22, x: -1.45, z: -8.5, kind: "blue", next: [23] },
    { id: 23, x: 1.45, z: -8.5, kind: "item", next: [24] },
    { id: 24, x: 4.36, z: -8.5, kind: "blue", next: [25] },
    { id: 25, x: 7.26, z: -8.5, kind: "red", next: [26] },
    { id: 26, x: 10.17, z: -8.5, kind: "blue", next: [27] },
    { id: 27, x: 12.98, z: -7.98, kind: "blue", next: [28] },
    { id: 28, x: 14.79, z: -5.79, kind: "event", next: [29] },
    { id: 29, x: 15, z: -2.9, kind: "blue", next: [0] },
    { id: 30, x: 0, z: 5.67, kind: "blue", next: [31] },
    { id: 31, x: 0, z: 2.83, kind: "item", next: [32] },
    { id: 32, x: 0, z: 0, kind: "red", next: [33] },
    { id: 33, x: 0, z: -2.83, kind: "event", next: [34] },
    { id: 34, x: 0, z: -5.67, kind: "blue", next: [22] },
  ],
};
