# FRC Strategy Calculator

Configure an (unknown) FRC game, describe theoretical robot strategies, and compare expected score vs. match time.

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # simulation unit tests
```

- **1 · Game setup** — period lengths (endgame is the last N seconds *of* teleop); game pieces, each with one or
  more sources (feeder, ground, …) that can have a limited supply (piece-limited); scoring targets that accept one or
  more piece types, with an optional slot limit (slot-limited), fill penalties and set bonuses; endgame elements
  (multi-level, optional carried game pieces); auto actions; ranking-point goals. Presets for 2013, 2019 and 2022–2026-style games, plus 2023–2026 Einstein finals with real robots (each finalist fitted to its division component OPRs and to its Einstein tracking; see `docs/elite-action-timings.md`).
  Also: a held-piece limit, timed boost windows (2024 amplification, optionally banked until a robot lines up), active windows on targets (2026 hub
  shifts), and set bonuses (2023 links). A **field map** places every pickup source, scoring spot and endgame element, each
  with how robots arrive there: precise stop, drive into a wall, or drive through. A source can be split into several
  **feeder stations** sharing its supply (2025: two coral stations; 2013: double- and single-wide feeders), each with its
  own spot, robots-at-once lanes, and whether grabbing a thrown-out piece off the floor still ties it up. Robots use the
  fastest station (drive + waiting for a free lane) unless a pattern pins one.
- **2 · Robots & comparison** — per-robot auto (preloads or pieces from a source), an ordered (optionally looping) list of teleop cycle
  patterns (e.g. clear the ground pieces, then switch to the feeder), and endgame strategy; live chart, match playback,
  and a results table. Up to 8 robots.
- **3 · Match** — pick up to 3 robots per alliance from page 2 (designs can repeat). Each alliance shares slot limits,
  piece supplies, boost windows and set bonuses; robots claim work in time order (the cycle that finishes first commits
  first), idle robots wake when a partner changes shared state (e.g. passes them pieces), and points handed to the
  opponent (2025 processor) count for the other side. Both alliances run in one event loop with **traffic** (field drive
  mode, toggle on the page): robots whose paths pass within 1.5 m at the same time, partners or opponents, each lose
  ~0.3 s (measured from 2023 Zebra tracking, weighted by a 60% meet chance). Opponents are placed on your map using the
  game's field symmetry (mirrored or rotated, set on the field map). A robot can **play defense** with a defense pattern: it
  drives to a spot where the opponents already have traffic and guards it for a set time, until the pattern's condition
  ends, or until it leaves for endgame, and each opposing cycle routed within its radius meanwhile pays a delay (2024
  Einstein: 2 s, 1.5 m at a stage-leg choke point; 2026 Einstein: 7 s, 2 m in the opponents' shooting area). Defense
  patterns mix with cycle patterns: defend once out of pieces, or (2026) pass while the opponents' hub is off and defend
  while it's on. Targets can carry the opponents' active windows (2026 hub shifts); the blue side of a match uses them. Shows score, winner, RP (win + bonus), per-robot contribution, time lost to
  traffic and defense, shared-resource usage and routes.
- **Drivetrain** — every robot is a swerve with 4 × Kraken X60 (FOC optional) and 4" wheels on WCP Swerve X2 modules
  (X1–X4 ratio sets, any pinion) or a custom ratio. In field mode, each drive leg is timed from map distance with a motor
  model (stator + supply current limits, battery sag, traction), the arrival type, and speed carried out of drive-throughs.
  Driver caps fitted to elite match tracking limit cruise speed (90% of free speed, at most 4.5 m/s) and acceleration
  (6 m/s²); a "Very low & compact" checkbox raises them (5.5 m/s, 8 m/s²) for robots under about 1 ft tall while driving.
  The robot card suggests the ideal ratio for the legs that strategy actually drives and ranks the WCP options.
  Robots can still use typed-in drive seconds instead (older saves load that way).

The simulation is expected-value (accuracies applied as averages). State is saved to localStorage;
use Export/Import for JSON files. Engine: `src/sim.ts`; drivetrain physics: `src/physics.ts`.
