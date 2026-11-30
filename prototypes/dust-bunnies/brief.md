# Game Brief: Dust Bunnies (working title: Under the Couch)

## In your words
- I want to make a party game I can play with my friends that supports custom mods and items etc. Search steam for games similar to pummel party and lego party- the main character should be a silly little cat
- (picked concept: Cat Cafe Board Chaos)
- while I install lets brainstorm some more ideas for the game- stay with the same genre of party games (should be up to 8 players) but think of some general theme for the characters-
- lets get rid of the cats- give me some more ideas, there needs to be unlockable cosmetics that makes everyone look unique
- think of something that hasn't been done
- (picked theme: Dust Bunnies · turns: One at a time)
- other house hazards like a dog or cat etc- cosmetic list. win condition should be about collecting something on the board- it should cost a currency that is won from minigames. when a minigame is won the person who won should roll first next turn. the settings should all be changeable when creating the match

**Pitch:** When the family leaves, up to 8 dust bunnies race around the hidden corners of the house, winning Couch Change in minigames to buy Shiny Things, while the Vacuum, the Dog and the Cat hunt them down.

**Genre:** party board game with minigames

**Controls:** gamepad or shared keyboard, one input per player: roll, move, play minigames *(guessed)*

**Question:** Is a round of one-at-a-time turns plus an all-player minigame fun, and does buying Shinys with minigame winnings make every minigame matter? *(guessed)*

**Hooks:** cosmetics are lost things you find (button eyes, bottle-cap hats); house hazards with counter items (the Vacuum, the Dog, the Cat); the minigame winner rolls first; bunnies grow as they gather fluff (bigger is stronger and slower, and the Vacuum targets them first) *(guessed)*

**Intent:** needs N players: 2–8, bots in empty seats *(you said up to 8)*

## Look and references
- Look: tiny-world 3D macro view of a real house: giant furniture, warm afternoon light, dust motes floating in sunbeams. Bunnies are soft fuzzy fluffballs, each with a clear colour ring and name tag. Hazards loom huge; the Vacuum is loud and terrifying. Every figure drawn: no emoji, no plain spheres *(guessed)*
- References: Pummel Party (board, items, sabotage; workshop for mods), LEGO Party! (themed boards, buying the win currency)
- View: 3D · Camera: angled top-down over the board, zooming to the bunny whose turn it is *(guessed)*

## First minute
Everyone joins; bots fill empty seats. A one-line goal: "Buy the most Shiny Things." Each bunny takes its turn rolling and moving across Under the Couch, and someone lands near the Dog. Then the first minigame (Vacuum Run) has all 8 playing at once; Couch Change pays out by place. The winner rolls first next round and is the first close enough to buy a Shiny *(guessed)*.

## Challenge
Round 1: nobody can afford a Shiny (start with 10 change; a Shiny costs 20). By round 3 the Vacuum sweeps and the Dog and Cat roam, so a bad roll costs a Shiny. Late rounds, Spring Cleaning ramps the hazards up *(guessed)*.

## Core loop
- Minigame results set the turn order
- Each bunny rolls and moves, buying a Shiny Thing if it reaches one; items sabotage others
- House hazards act
- Everyone plays a minigame and earns Couch Change by place; the winner rolls first next round

## Goal & fail state
- Win: most Shiny Things after the last round (default 20); ties go to the most Couch Change. Lose: finish with fewer Shinys.

## Features
- [x] Under the Couch board: one-at-a-time turns for 2–8 players, bots fill seats
- [x] Shiny Things bought with Couch Change, which then move to a new spot
- [x] Minigames after each round: pay out by place, winner rolls first
- [x] House hazards: the Vacuum, the Dog, the Cat, each with a counter item (thin stand-in)
- [x] Sabotage items: Big Sneeze, Crumb Trail, Tennis Ball, Laser Pointer, Sticky Tape (thin stand-in)
- [x] Match settings: every rule changeable when creating a match (thin stand-in)
- [x] Lost-and-Found cosmetics: unlocks across slots, a unique colour per player

## Your systems
- Board turns and movement · in the slice
- Couch Change economy and Shiny Things · in the slice
- Minigames with payout and turn order · in the slice
- House hazards · thin stand-in *(guessed)*
- Items · thin stand-in *(guessed)*
- Match settings · thin stand-in *(guessed)*
- Unlockable cosmetics · thin stand-in *(guessed)*
- Custom mods (items, boards, minigames, cosmetics) · later *(guessed)*

## Keep
-

## Avoid
- Cats as the player characters (a cat is fine as a house hazard)
- A theme that's been done before

## Out of scope
- Loading and sharing mods: grow it (items, boards, minigames and cosmetics are data files from day one, so mods can be added later)
- Online play with friends on other machines: needs a server (local play and bots first)
- More boards (Behind the Fridge, Under the Bed, The Dryer): add it as a feature
- The full cosmetic list and achievements: add it as a feature
- More hazards (Roomba, Toddler, Mousetrap, Spider Web, Ants, The Draft): add it as a feature

## Build order
1. The slice: Under the Couch board, 1 human plus bots, roll and move, buying Shinys, one minigame with payout and winner-first turn order; most Shinys after 5 rounds wins
2. Hazards: the Vacuum, then the Dog and the Cat
3. Items and their counters
4. 8 players and the match settings screen
5. Lost-and-Found cosmetics

---
**Kill condition:** if waiting through 7 other turns still feels dull after two tuning rounds, switch to simultaneous moves *(guessed)*

**Who it's for / what they feel:** a group of friends on one couch, laughing at sabotage and screaming at the Vacuum *(guessed)*

**Games you love / don't:** Love Pummel Party and LEGO Party! (board plus minigames; Pummel Party's mod workshop)
