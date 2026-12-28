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
  (multi-level, optional carried game pieces); auto actions; ranking-point goals. Presets for 2013 and 2022–2026-style games.
  Also: a held-piece limit, timed boost windows (2024 amplification), active windows on targets (2026 hub
  shifts), and set bonuses (2023 links). A **field map** places every pickup source, scoring spot and endgame element, each
  with how robots arrive there: precise stop, drive into a wall, or drive through.
- **2 · Robots & comparison** — per-robot auto (preloads or pieces from a source), an ordered (optionally looping) list of teleop cycle
  patterns (e.g. clear the ground pieces, then switch to the feeder), and endgame strategy; live chart, match playback,
  and a results table. Up to 8 robots.
- **3 · Match** — pick up to 3 robots per alliance from page 2 (designs can repeat). Each alliance shares slot limits,
  piece supplies, boost windows and set bonuses; robots claim work in time order (the cycle that finishes first commits
  first), idle robots wake when a partner changes shared state (e.g. passes them pieces), and points handed to the
  opponent (2025 processor) count for the other side. Shows score, winner, RP (win + bonus), per-robot contribution,
  shared-resource usage and routes.
- **Drivetrain** — every robot is a swerve with 4 × Kraken X60 (FOC optional) and 4" wheels on WCP Swerve X2 modules
  (X1–X4 ratio sets, any pinion) or a custom ratio. In field mode, each drive leg is timed from map distance with a motor
  model (stator + supply current limits, battery sag, traction), the arrival type, and speed carried out of drive-throughs.
  The robot card suggests the ideal ratio for the legs that strategy actually drives and ranks the WCP options.
  Robots can still use typed-in drive seconds instead (older saves load that way).

The simulation is expected-value (accuracies applied as averages). State is saved to localStorage;
use Export/Import for JSON files. Engine: `src/sim.ts`; drivetrain physics: `src/physics.ts`.
