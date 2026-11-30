// PROTOTYPE - NOT FOR PRODUCTION
// Question: Is a round of one-at-a-time turns plus an all-player minigame fun, and does buying Shinys with minigame winnings make every minigame matter?
// Date: 2026-11-30
// Every tuning value lives here, each with value, min, max and step. The game reads them live
// through tune.<name> (index.html); the tweak panel, an add-on, writes them back here.
// The match settings screen writes the "Match settings" values below before a match starts.
window.CONFIG = {
  seed: 1, // every gameplay random call reads rng(), seeded from this (or ?seed= in the address)
  volume: { value: 0.5, min: 0, max: 1, step: 0.05 },

  // ---- Match settings (changeable on the setup screen) ------------------------------------
  players:      { value: 8,  min: 2, max: 8,  step: 1 },  // bunnies in the match; bots fill seats humans don't take
  humans:       { value: 1,  min: 1, max: 4,  step: 1 },  // people on this keyboard (P1 arrows, P2 WASD, P3 IJKL, P4 numpad)
  rounds:       { value: 5,  min: 3, max: 20, step: 1 },  // the slice plays 5; the brief's full match is 20
  startChange:  { value: 10, min: 0, max: 40, step: 1 },  // Couch Change each bunny starts with
  shinyCost:    { value: 20, min: 5, max: 40, step: 1 },  // price of one Shiny Thing
  hazardsOn:    { value: 1,  min: 0, max: 1,  step: 1 },  // 1 = the Dog, the Cat and the Vacuum play
  itemsOn:      { value: 1,  min: 0, max: 1,  step: 1 },  // 1 = item spaces give items
  botSkill:     { value: 0.6, min: 0, max: 1, step: 0.05 }, // 0 = clumsy bots, 1 = sharp bots (minigame reactions, item use)

  // ---- Board spaces ---------------------------------------------------------------------------
  blueGain:     { value: 3,  min: 0, max: 10, step: 1 },  // change gained landing on a blue space
  redLoss:      { value: 3,  min: 0, max: 10, step: 1 },  // change lost landing on a red space
  diceSides:    { value: 8,  min: 4, max: 10, step: 1 },  // a roll is 1..diceSides
  maxItems:     { value: 2,  min: 1, max: 4,  step: 1 },  // items a bunny can hold
  shinyMinMove: { value: 4,  min: 2, max: 15, step: 1 },  // a bought Shiny moves at least this many spaces ahead
  shinyMaxMove: { value: 10, min: 4, max: 30, step: 1 },  // ...and at most this many spaces ahead (path distance)

  // ---- House hazards ----------------------------------------------------------------------------
  hazardStartRound: { value: 2, min: 1, max: 10, step: 1 }, // first round the Dog and the Cat roam
  vacuumStartRound: { value: 3, min: 1, max: 10, step: 1 }, // first round the Vacuum sweeps (warned one round ahead)
  dogSteps:     { value: 3,  min: 1, max: 8,  step: 1 },  // spaces the Dog roams each hazard phase
  catSteps:     { value: 2,  min: 1, max: 8,  step: 1 },  // spaces the Cat roams each hazard phase
  dogLoss:      { value: 5,  min: 0, max: 20, step: 1 },  // change the Dog knocks out of a bunny it reaches
  dogKnockBack: { value: 3,  min: 0, max: 8,  step: 1 },  // spaces the Dog chases a bunny back
  catSteal:     { value: 1,  min: 0, max: 3,  step: 1 },  // Shinys the Cat bats away from a bunny it reaches
  vacuumSpan:   { value: 5,  min: 2, max: 12, step: 1 },  // spaces the Vacuum sweeps
  vacuumLossChange: { value: 10, min: 0, max: 30, step: 1 }, // change lost to the sweep when a bunny has no Shiny
  springCleaningRounds: { value: 2, min: 0, max: 5, step: 1 }, // last N rounds: Spring Cleaning ramps the hazards
  springCleaningBoost:  { value: 2, min: 0, max: 6, step: 1 }, // extra hazard steps and sweep span during Spring Cleaning

  // ---- Minigame payout (Couch Change by place) ----------------------------------------------
  pay1: { value: 12, min: 0, max: 30, step: 1 },
  pay2: { value: 8,  min: 0, max: 30, step: 1 },
  pay3: { value: 5,  min: 0, max: 30, step: 1 },
  pay4: { value: 3,  min: 0, max: 30, step: 1 },
  payRest: { value: 1, min: 0, max: 10, step: 1 }, // 5th place and below

  // ---- Vacuum Run (the minigame) ------------------------------------------------------------
  mgDuration:     { value: 25,  min: 10, max: 60, step: 1 },    // seconds to survive
  mgBunnySpeed:   { value: 6.5, min: 2, max: 14, step: 0.1 },   // units per second
  mgDashSpeed:    { value: 16,  min: 6, max: 30, step: 0.5 },   // units per second while dashing
  mgDashTime:     { value: 0.18, min: 0.05, max: 0.5, step: 0.01 }, // seconds a dash lasts
  mgDashCooldown: { value: 1.6, min: 0.3, max: 5, step: 0.1 },  // seconds between dashes
  mgVacSpeed:     { value: 3.2, min: 1, max: 10, step: 0.1 },   // Vacuum speed at the start, units per second
  mgVacSpeedEnd:  { value: 6.0, min: 1, max: 14, step: 0.1 },   // Vacuum speed at the end (ramps linearly)
  mgSuckRadius:   { value: 4.5, min: 1, max: 10, step: 0.1 },   // suction pulls bunnies inside this radius
  mgSuckPull:     { value: 4.0, min: 0, max: 12, step: 0.1 },   // pull speed at the nozzle edge, units per second
  mgCatchRadius:  { value: 1.3, min: 0.4, max: 3, step: 0.05 }, // touching the nozzle within this = sucked up
  mgFluffCount:   { value: 14,  min: 0, max: 40, step: 1 },     // fluff bits on the rug at once
  mgArenaW:       { value: 26,  min: 12, max: 40, step: 1 },    // rug width, units
  mgArenaD:       { value: 15,  min: 8, max: 30, step: 1 },     // rug depth, units

  // ---- Pace (visual timings; logic still steps on the fixed step) ------------------------------
  hopTime:      { value: 0.22, min: 0.08, max: 0.6, step: 0.01 }, // seconds per space moved
  botThink:     { value: 0.55, min: 0.1, max: 2, step: 0.05 },    // seconds a bot waits before acting
  rollTime:     { value: 0.8, min: 0.2, max: 2, step: 0.05 },     // seconds the die tumbles
  messageTime:  { value: 1.4, min: 0.4, max: 4, step: 0.1 },      // seconds a board message holds

  // ---- Bunnies grow as they gather fluff ----------------------------------------------------
  growPerShiny: { value: 0.12, min: 0, max: 0.4, step: 0.01 },    // bunny scale added per Shiny held

  // ---- Vacuum Run: feel, vacuum AI and bots ---------------------------------------------------
  mgIntroTime: { value: 2.5, min: 1, max: 6, step: 0.1 }, // s: intro card before the countdown
  mgCountStep: { value: 0.7, min: 0.3, max: 1.2, step: 0.05 }, // s: each 3-2-1 beat
  mgEndHold: { value: 1.0, min: 0.2, max: 3, step: 0.1 }, // s: pause after the end before results
  mgResultsTime: { value: 3, min: 1, max: 8, step: 0.5 }, // s: results card
  mgAccelTime: { value: 0.06, min: 0.01, max: 0.4, step: 0.01 }, // s: time to reach full speed
  mgDashBuffer: { value: 0.12, min: 0, max: 0.3, step: 0.01 }, // s: a dash pressed this early still fires
  mgBunnyRadius: { value: 0.55, min: 0.3, max: 1, step: 0.05 }, // units: bunny collision radius at scale 1
  mgBunnyPush: { value: 25, min: 2, max: 60, step: 1 }, // 1/s: how hard bunnies push apart
  mgVacNozzle: { value: 1.4, min: 0, max: 3, step: 0.05 }, // units: nozzle distance in front of the vacuum
  mgVacBodyRadius: { value: 1.3, min: 0.5, max: 3, step: 0.05 }, // units: solid vacuum body
  mgVacTurnRate: { value: 1.6, min: 0.3, max: 6, step: 0.1 }, // rad/s: vacuum turn speed
  mgVacRetarget: { value: 2.0, min: 0.5, max: 6, step: 0.1 }, // s: vacuum picks a new target this often
  mgVacFluffWeight: { value: 1.0, min: 0, max: 5, step: 0.1 }, // units/fluff: each fluff held makes a bunny this much 'closer' to the vacuum
  mgVacSweepAngle: { value: 0.45, min: 0, max: 1.2, step: 0.05 }, // rad: zig-zag width
  mgVacSweepRate: { value: 2.4, min: 0, max: 8, step: 0.1 }, // rad/s: zig-zag speed
  mgSuckTime: { value: 0.45, min: 0.1, max: 1.5, step: 0.05 }, // s: spin-shrink when caught
  mgCatchFreeze: { value: 0.1, min: 0, max: 0.3, step: 0.01 }, // s: freeze on a catch
  mgSuckShake: { value: 0.35, min: 0, max: 2, step: 0.05 }, // trauma/s: shake while suction pulls
  mgFluffRadius: { value: 0.35, min: 0.1, max: 1, step: 0.05 }, // units: fluff pickup radius
  mgFluffClear: { value: 5, min: 1, max: 12, step: 0.5 }, // units: fluff never spawns this close to the vacuum
  mgCamZoom: { value: 1.25, min: 0.8, max: 2, step: 0.05 }, // x: arena camera zoom
  mgMsgTime: { value: 1.8, min: 0.5, max: 4, step: 0.1 }, // s: 'got sucked up' message
  mgBotReactSlow: { value: 0.5, min: 0.1, max: 1.5, step: 0.05 }, // s: bot reaction at skill 0
  mgBotReactFast: { value: 0.12, min: 0.05, max: 0.8, step: 0.01 }, // s: bot reaction at skill 1
  mgBotDangerLo: { value: 1.0, min: 0.5, max: 3, step: 0.05 }, // x: bot flee radius at skill 0, times mgSuckRadius
  mgBotDangerHi: { value: 1.7, min: 0.5, max: 3, step: 0.05 }, // x: bot flee radius at skill 1, times mgSuckRadius
  mgBotDashLo: { value: 0.15, min: 0, max: 1, step: 0.05 }, // chance: bot escape-dash chance at skill 0
  mgBotDashHi: { value: 0.8, min: 0, max: 1, step: 0.05 }, // chance: bot escape-dash chance at skill 1
  mgBotSpeedLo: { value: 0.85, min: 0.5, max: 1, step: 0.01 }, // x: bot speed at skill 0, times mgBunnySpeed
  mgBotSteerSlow: { value: 0.3, min: 0.02, max: 1, step: 0.01 }, // s: bot steering smoothing at skill 0
  mgBotSteerFast: { value: 0.08, min: 0.02, max: 1, step: 0.01 }, // s: bot steering smoothing at skill 1
  mgBotJitter: { value: 0.6, min: 0, max: 1.5, step: 0.05 }, // rad: bot wobble

  // ---- Board phase: camera, pace, items, events, hazard movement --------------------------------
  turnZoom: { value: 2.0, min: 1, max: 4, step: 0.1 }, // zoom: camera zoom on the bunny whose turn it is
  junctionZoom: { value: 1.8, min: 1, max: 4, step: 0.1 }, // zoom: camera zoom while choosing a way at a junction
  chaseZoom: { value: 1.5, min: 1, max: 4, step: 0.1 }, // zoom: camera zoom when a hazard chases a bunny
  hazardZoom: { value: 1, min: 0.6, max: 2, step: 0.1 }, // zoom: camera zoom for the hazard phase
  turnIntroTime: { value: 0.7, min: 0.2, max: 2, step: 0.05 }, // s: turn banner before input
  hopHeight: { value: 0.9, min: 0.2, max: 2, step: 0.05 }, // units: hop arc height
  pushHopFactor: { value: 0.6, min: 0.3, max: 1.5, step: 0.05 }, // x: pushed-back hops, times hopTime
  dieHoldTime: { value: 0.45, min: 0.1, max: 1.5, step: 0.05 }, // s: die result holds before moving
  sneezeBack: { value: 3, min: 1, max: 8, step: 1 }, // spaces: Big Sneeze blows a rival back
  crumbDice: { value: 2, min: 2, max: 3, step: 1 }, // dice: Crumb Trail rolls this many dice
  eventPenny: { value: 5, min: 0, max: 20, step: 1 }, // change: event: a penny under the cushion
  eventDraft: { value: 2, min: 1, max: 6, step: 1 }, // spaces: event: a draft blows you forward
  eventSock: { value: 3, min: 0, max: 15, step: 1 }, // change: event: a lost sock
  dogDrift: { value: 0.6, min: 0, max: 1, step: 0.05 }, // chance: the Dog steps toward the leader
  hazardHopTime: { value: 0.3, min: 0.1, max: 1, step: 0.02 }, // s/space: Dog and Cat roam speed
  chaseHopTime: { value: 0.13, min: 0.05, max: 0.5, step: 0.01 }, // s/space: chased-back speed
  vacuumHopTime: { value: 0.24, min: 0.08, max: 0.8, step: 0.02 }, // s/space: Vacuum sweep speed
  hazardSpawnGap: { value: 5, min: 1, max: 15, step: 1 }, // spaces: Dog and Cat start this far from the start space
  crowdRadius: { value: 0.75, min: 0.3, max: 1.5, step: 0.05 }, // units: bunnies sharing a space spread this far
};
