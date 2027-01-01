# Elite robot action timings

Reference for building a new game preset (2027 onward) from the game manual. Every number here was **measured** from match tracking data or taken from a team's published technical binder, unless marked *assumed*. Use it to fill in pattern timings, endgame timings and drivetrain settings for an "elite" robot. Then scale down for typical robots (see [Scaling](#scaling-to-non-elite-robots)).

Status: **2026 (REBUILT) measured. 2023 (CHARGED UP) measured from Zebra RF tracking at the PNW District Championship. Einstein 2023–2026 tracked** with a local Parallax run (see [Gaps](#gaps-and-planned-data)).

## How to use this when building a preset

1. **Drive legs:** use field mode and place the sources, targets and endgame elements on the field map. Keep the app's default `pathFactor` 1.15 and `legOverhead` 0.1 s. With the drive model's driver caps, they reproduce elite leg times for 1–6 m legs (see [Driving](#driving)). Tick **Very low & compact** only for a robot under about 1 ft tall while driving. For full-field legs of 10–15 m, the model is still about 1–2 s fast per leg; see [Long legs](#long-legs-615-m-elite-2023-zebra). Don't type drive seconds by hand.
2. **Pickup and score times:** pick the closest action archetype in [Action archetypes](#action-archetypes) and use its median for an elite robot. Use p25 for "best in the world" and p75 for a solid playoff robot.
3. **Endgame:** use [Endgame](#endgame) for the execute time and the time-before-end that robots commit.
4. **Note what doesn't transfer:** game-specific geometry, such as bump crossings, changes every year. Treat those rows as analogies, not values.

Percentiles below are over individual events (actions or moves), pooled across elite robots, unless they say "per team".

## Data sources

| Source | What it gives | Coverage |
| --- | --- | --- |
| [Parallax](https://parallax.team2102.org/) public data (Team 2102, AGPL-3.0, [repo](https://github.com/Paradox2102/frc-vision-scorer)) | Per-robot field positions at 10 Hz (≈0.25 m median error, ≈86% of visible time tracked) and shot/pass volley events with frame times | 2026 Curie, California Southern State Championship and Beach Blitz: 350 matches (one, `2026cabl_qm29`, failed to download) |
| [254 2026 technical binder](https://media.team254.com/2026/12/c0cb3d22-2026-technical-binder.pdf) | Drivetrain specs and design targets | 2026 |
| [254 2025 binder](https://media.team254.com/2025/09/985607eb-2025-Tech-Binder-254.pdf), [254 2024 binder](https://media.team254.com/2024/10/8f2607a0-2024-Tech-Binder.pdf) | Drivetrain specs | For the pending 2023–2025 validation |
| 2910 2023 technical binder ("Phantom", PDF provided by the user) | MK4i, L3 gears with a custom 18T pinion: **4.76:1, 23 ft/s**, Falcon 500. Design targets: arm stowed to any level in under 1 s (0.5 s goal), extension under 0.2 s, wrist 0.2 s, solo balance under 3 s, about 5 s auto cycles | 2023 |
| [4414 2026 binder](https://2026.team4414.com/) | 7.67:1, low current draw while shooting | Legal and included. Only 4414's **2023** drive is excluded from drive statistics: it used more than 4 thrust motors, which has been illegal since the 2024 rule change |
| Zebra MotionWorks RF tracking via The Blue Alliance (`/match/<key>/zebra_motionworks`) | Per-robot positions at 10 Hz from tags on the robots: known identity, no vision gaps (median coverage 100%) | 2023 Pacific Northwest District Championship (`2023pncmp`): 107 of 115 matches (qm1–3 and qm32–36 have no data), 49 teams, 623 robot-matches |

**Elite set (2026):** the top 15% of each event by Parallax's hub points per match (at least 5 per event), plus 254. That's 26 robots, 4414 included. At Curie: 1987, 7028, 870, 6800, 254, 5907, 5193, 1498, 8613, 571, 6615. At California State: 1388, 1538, 294, 3476, 4322, 4414, 5474, 7415, 9408. At Beach Blitz: 2122, 3128, 359, 3647, 6995, 9408.

**Elite set (2023pncmp):** the top 10 by event OPR: 2910, 2521, 1318, 3218, 2930, 955, 3663, 4131, 2811, 2046. The event winners were 2910, 2046, 948 and 1983. This is a district championship rather than Einstein, so "elite" here is a step below the 2026 set. Expect Einstein robots to be somewhat faster on pickups and scoring.

**Zebra frame.** For 2023 the data is in feet, rotated 180° from WPILib: blue starts near x = 47 ft, and substations are at low y. Convert with `x = 16.541 − 0.3048·x_ft` and `y = 8.016 − 0.3048·y_ft`. The clock starts at auto start: auto runs 0–15 s, and teleop runs 18–153 s.

**Caveats.** Parallax positions are vision estimates with tracking gaps. Robots are only measured while identified, and time is split at gaps longer than 1 s. Clean rest-to-rest moves are rare in 2026, because robots shoot on the move. So the drive sample is small (51 elite moves), and moves longer than 4 m are barely represented.

## Driving

### Rest-to-rest straight moves (elite, 2026)

Moves are measured from the last sample under 0.3 m/s to the next sample under 0.3 m/s. Each must be at least 85% straight, start and end with a stop held for at least 0.3 s, and not cross a bump or trench.

| Distance | n | Measured p25 / median (s) | Peak speed, median (m/s) | App model, pure motion (s) | App model leg, with path factor and overhead (s) |
| --- | --- | --- | --- | --- | --- |
| 1–2 m (median 1.30) | 31 | 1.10 / 1.30 | 2.0 | 1.14 | **1.32** |
| 2–3.5 m (median 2.63) | 16 | 1.48 / 1.65 | 2.5 | 1.62 | **1.84** |
| 3.5–6 m (median 4.02) | 4 | 1.98 / 2.10 | 3.3 | 2.08 | **2.31** |

The model rows use a 254-like drivetrain: about 8.1:1 (12.5 ft/s free speed), FOC, 150 lb, 80 A stator, 60 A supply, wheel friction (COF) 1.1, with the normal driver caps (see [Drive model caps](#drive-model-caps)).

- **The app's default leg model is within about 0.2 s of the elite median for 1–6 m legs** (slightly slow at 2–6 m). The fastest quartile is about 0.1 s under pure motion.
- A trapezoid fit to real moves of 2 m or more gives an **effective acceleration of about 3.8 m/s² median (p25 2.6, p75 4.6, n=20)**. Real drivers and software acceleration limits don't use full traction. The model now caps acceleration and braking at 6 m/s² (see [Drive model caps](#drive-model-caps)).

### Long legs, 6–15 m (elite, 2023 Zebra)

Legs are measured from the end of one stop to the start of the next. A stop is speed under 0.5 m/s for at least 0.3 s. These aren't filtered for straightness (median straight-line distance ÷ path length is 0.89) or for traffic, so they include routing around the charge station, the loading zone and defenders. That is how full-field legs are driven in matches.

| Leg (teleop) | n | Straight-line d / path (m) | Measured p10 / p25 / median (s) | Peak speed, median / p90 (m/s) | App model leg (s) |
| --- | --- | --- | --- | --- | --- |
| Single substation ↔ grid | 315 | 12.7 / 14.2 | 4.9 / 5.3 / **6.2** | 3.7–3.9 / 4.4 | 4.5 |
| Double substation ↔ grid | 269 | 13.5 / 15.2 | 5.2 / 5.9 / **6.7** | 3.7–3.8 / 4.2–4.5 | 4.7 |
| Midfield floor ↔ grid | 301 | 6.4–8.9 / 9.0–11.7 | 3.2 / 4.1 / **5.5–5.9** | 3.2–3.3 / 3.9–4.0 | 2.9–3.5 |
| Grid → charge station (mount) | 97 | 1.1 / 1.5 | 0.5 / 1.0 / 1.6 | 1.2 / 2.5 | — |

The model leg uses the default drivetrain with the normal caps, the 1.15 path factor and 0.1 s overhead. A Falcon-L3-equivalent drive gives nearly the same times (both hit the 4.5 m/s cap).

- **The app's leg model is still too fast on long legs.** Against all 584 elite substation ↔ grid legs, measured minus model is +0.5 s at p10, **+1.0 s at p25 and +1.85 s at the median** (legs at least 85% straight: about +1.3 s median). The path factor isn't the problem: the measured path ÷ distance of 1.12 matches the 1.15 default. Robots can launch hard: 2910's best launch from rest reached 3 m/s in 0.4–0.5 s, about 6–7.5 m/s² average, close to the model's traction limit. Other robots' best launch per match took 0.6–0.9 s. But they don't hold full throttle for the whole leg, so the missing time comes from partial throttle, steering and traffic, not from the motors.
- **Caps can't close this gap.** Any speed or acceleration cap that slows the 13 m legs enough makes the clean 2026 short moves 0.3–0.8 s too slow. Even with the measured peak speed (3.77 m/s median) and 3.7 m/s², a straight trapezoid gives about 4.9 s for a 13 m leg against 5.9 s measured. The extra second is lining up at the substation or grid, steering, and traffic, not drivetrain behaviour.
- **Practical rule for a 2027 preset:** keep the default model for legs up to about 6 m. For full-field legs of 10–15 m, add about **+1 s per leg for an elite robot (p25)** or **+1.5–2 s (median)** on top of the model time. One way is to set `legOverhead` to about 1.1–2 s on patterns built from long legs. Equivalently, elite robots average **2.3–2.6 m/s along the path** on a full-field leg. About 0.5 s of this is traffic (see [Traffic](#traffic-2023-zebra)). The Match tab models traffic itself, so for match simulations use about **+0.5 s (p25) / +1.3 s (median)** instead.

### Acceleration from rest (2023 Zebra)

Distance from the rest point against time, for straight launches from a standstill of at least 0.3 s. Comparing distance avoids differentiating 10 Hz positions. The model is a Python port of `physics.ts` `profile()` with a selectable motor ([launch_check.py](../tools/action-timings/launch_check.py)); it reproduces the app's numbers exactly.

| Distance from rest (m) | 0.5 s | 1.0 s | 2.0 s |
| --- | --- | --- | --- |
| Model of 2910's drive (4 Falcons, FOC, 4.75:1, 4" wheels, 70 A supply, 150 lb) | 1.06 | 3.39 | **9.41** |
| 2910: hardest launch / next four hardest | — | — | **9.40** / 8.5–8.7 |
| 2910: top 10% of launches (n=490) | 0.90 | 2.80 | 7.37 |
| Other top-10 teams at 2023pncmp: top 10% / best launches | 0.6–0.9 | 1.9–2.4 | 4.6–5.7 / 5.0–6.6 |
| Model, 4 Falcons, L3 (6.12:1) / L2 (6.75:1) | 1.05 | 3.24 | 8.43 / 8.02 |

- **The physics is right.** Modelled with its real gearing, 2910's drive matches its hardest launch to within 1%. Over the first 0.7 s, the model also matches the top 10% of launches. Keep the motor, current-limit and traction model as it is.
- **Real launches level off early.** Robots start at full acceleration, but their speed levels off at about 3.5–4.5 m/s. At 2 s, other top teams' best launches are 20–40% short of the model. One reason shows in 2910's 2023 code: the joystick input is squared, so holding the stick at 80% commands 64% of the maximum. That's ≈4.3 m/s, close to the 4.4 m/s 2910 typically held.
- **2910 2023 hardware.** It was a standard one-drive, one-steer swerve per module: the CAD, the binder and video of the robot when it flipped at IRI all show this. The public code (last updated November 2023) has a `USING_SECONDARY_DRIVE_MOTOR = true` flag for Phantom. Treat it as an off-season or unused setting. The launch data agrees: with the flag on, the one drive motor per module would be limited to 30 A supply, and the model would give only 8.48 m at 2 s.
- **Wheel friction (CoF) isn't what limits launches in matches.** Sled tests put carpet CoF at about 0.9 (Colsons) to 1.5 (black nitrile) to 1.9–2.3 (Vex Grip V2, SLS-printed, MK5n spiky tread). The app uses 1.1, which caps acceleration at 10.8 m/s². Fitting d = ½·a·(t − t₀)² to the first 0.7 s of each Zebra launch (t₀ free, to absorb start-time error) gives much lower peaks. 2910: p90 5.5, p95 6.2, max 8.0 m/s² (μ-equivalent 0.56–0.8). Other top-10 teams: p95 3.8–4.5 m/s² (0.38–0.46). That matches the 2026 trapezoid fit (≈3.8 m/s² median). Likely limits: weight transfer and tipping with tall mechanisms, software ramp or slew limits, current limits, and drivers easing in. Zebra's own position filtering may also round off the sharpest starts. **Raising CoF to the sled values would make the model less realistic, not more.** Keep 1.1 as the physical ceiling. The separate driver/software acceleration cap is now in the model (below).
- **Robot height looks like the limit (2024 Einstein, Parallax).** The user's hypothesis: a robot's travel height sets how hard it can accelerate and brake, and so how much of its free speed it uses. The tipping limit is about g × (half the wheelbase) ÷ (CG height). A robot under 1 ft tall can use its full traction, while a tall robot has to ease in. Distance covered from rest ([launch2024.py](../tools/action-timings/launch2024.py), launches that cover more than 1 m in 1.5 s, 8+ per team):
  - 1690, under 1 ft tall in travel configuration, launches hardest of the 22 teams: a median of **2.02 m at 1 s** (others 1.2–1.9), and p90 5.49 m at 1.5 s (others 3.3–5.3). Its p90 at 1 s (3.01 m, about 6 m/s² average) is 90% of the model's 3.36 m. Most teams reach 2.0–2.4 m, about 60–70% of the model.
  - Launch strength tracks held speed across teams (Spearman ρ = 0.70, n=18). The top three launchers (1690, 4613, 9072) are also the top three for held speed.
  - 2910 fits too. Its 2023 robot was very low and compact, and it had the hardest launches at 2023pncmp (p95 6.2, max 8.0 m/s², against 3.8–4.5 for other top teams). Its 2025 robot was also low, but it held only 65% of free speed, because 2025's reef ↔ station legs (2.3–3 m) are too short to get up to speed. Low robots still have to manage weight distribution: 2910 carried a 10 lb brass ballast bar opposite its arm.
  - **The app won't model CG height** (out of scope). Treat this as design guidance instead: **keep the robot low in its travel configuration.** On long legs, a low robot can use the traction and gearing it has. A tall robot gets about 4–6 m/s² out of them in practice. The app only has one switch: **Very low & compact**, which raises the caps (below).

#### Drive model caps

Implemented in `src/physics.ts` (`DRIVE_CAPS`). On top of the motor, current-limit and traction physics, the robot's cruise speed is capped at the **lower of a fraction of theoretical free speed and an absolute speed**, and acceleration and braking are capped:

| Drivetrain setting | Cruise cap | Accel / brake cap | Evidence |
| --- | --- | --- | --- |
| Normal | min(90% of free speed, **4.5 m/s**) | **6 m/s²** | Einstein held speeds: 2023 median 4.10, 2024 4.09 (p90 4.6–4.7). 16 ft/s robots held 87–91% of free speed; taller-geared ones no more in absolute terms (2910 2023 62–70%, 3061 2024 67%). Launches p95 3.8–6 m/s² |
| **Very low & compact** (checkbox) | min(92%, **5.5 m/s**) | **8 m/s²** | 1690 2024 held 5.03 m/s median (91%), 5.65 max. 2910 2023 held 5.55 m/s for 1 s and launched at up to 8 m/s² |

- The caps were chosen from these direct measurements and checked against leg times ([capcheck.ts](../tools/action-timings/capcheck.ts): `node capcheck.ts src/physics.ts full.json zebra2023_stops.json`). With `legOverhead` 0.1 s, the 2026 short-leg RMS error is 0.17 s. The default overhead dropped from 0.4 s to 0.1 s, because the old overhead partly stood in for gentle acceleration. Saved robots keep their stored overhead.
- A cap on a fraction of free speed alone made `bestRatio` reward ever-taller gearing (4.05:1, 25 ft/s, on 2023 legs). The absolute cap fixes that. Among ratios within 0.25% of the fastest, `bestRatio` now picks the one with the most torque.
- Cruise speed in the model for the default drivetrain (X3 11T, FOC): 4.50 m/s (86% of its 5.24 m/s free speed); 4.82 m/s with the low-profile caps.

### Top speed

| Measure | Value |
| --- | --- |
| 254 max speed held for 1 s, per match (n=15) | median **3.00 m/s**, p90 3.06. That's **≈79% of its 3.81 m/s (12.5 ft/s) free speed** |
| Elite max speed held for 1 s, per match (n=357) | median 2.80, p90 3.32 m/s |
| Elite best speed held for 1 s over the event (per team, n=26) | median 3.41 m/s |
| Parallax's own "max held for 1.5 s" (per team, elite) | median 2.36 m/s (254: 2.39) |
| Elite share of time moving (per team) | 64% (254: 72%) |
| Elite average speed including stops (per team) | 0.97 m/s (254: 1.21) |
| **Einstein 2026 (local Parallax run, 16 matches, 24 teams):** max speed held for 1 s, per robot-match (n=96) | median **3.66 m/s** (p25 3.38, p90 4.24). 254: median 3.50, max 3.77, which is **92–99% of its 3.81 m/s free speed**. Fastest per-team medians: 3506 4.25, 6324 4.10, 4065 4.00 |
| **Einstein 2025 (local Parallax run, 16 matches, 26 teams):** max speed held for 1 s, per robot-match (n=96) | median **2.99 m/s** (p25 2.75, p90 3.48). 1323: median 3.28, max 4.11, which is **67% (max 83%) of its 4.93 m/s (16.2 ft/s) free speed**. 2910: 2.97, max 3.47 (65%, max 76% of ≈4.54 m/s) |
| **Einstein 2024 (local Parallax run, 15 matches, 25 teams, clock from the scoreboard):** max speed held for 1 s, per robot-match (n=90) | median **4.09 m/s** (p25 3.63, p90 4.66). 4522: median 4.44, max 4.67, which is **91% (max 95%) of its measured 4.9 m/s**. 254: 4.20 (87% of ≈4.85 m/s). 1678: 4.23 (77% of ≈5.49 m/s). 6328: 4.05 (89% of its 15 ft/s software cap). 3061: 4.00 (67% of ≈5.94 m/s). Fastest: **1690** median **5.03**, max 5.65, which is **91% (max 102%) of its ≈5.54 m/s (18.2 ft/s) free speed**; then 4613 4.61, 9072 4.50 |
| Check of the local pipeline against public data (same match, `2026cur_qm8`) | Per-robot held speed differs by −0.53 to +0.56 m/s, mean +0.04: noisy but not biased. The local run tracks about 100% of the match against 73% in the public data, which gives slightly more chances to catch a fast window. Treat per-robot numbers as ±0.5 m/s and pooled medians as good to about ±0.1 |
| **2023pncmp (Zebra):** elite max speed held for 1 s, per robot-match (n=143) | median **3.59 m/s** (p25 3.34, p90 4.32). All robots: median 3.55 (n=623) |
| 2023pncmp: best per-team median | 2910: **4.42 m/s** (p90 4.65), 1983: 4.15, 3218 and 2471: about 4.2–4.5 peak per leg |
| **2910 across 2023 PNW events (Zebra):** 1 s held speed per match, median (max) | Sammamish **4.96 (5.55)**, Glacier Peak 4.65 (5.41), Yakima 4.98 (5.42), PNW Championship 4.42 (5.10) m/s. Peak samples reach 5.6–5.9 m/s. Across all robot-matches at these four events, a robot held at least 4.9 m/s for 1 s 25 times: 2910 did it 24 times, and 1983 once (5.01) |
| 2023pncmp: peak speed on a substation ↔ grid leg (elite) | median 3.7–3.9 m/s, p90 4.2–4.5, best individual legs about 5.0–5.4 |

**Model gap?** The app's top speed for the 254 drivetrain is 3.71 m/s (97% of free speed), while 2026 robots peaked around 80% of free speed in qualification matches. On Einstein, 254 held 3.5 m/s (92%) and peaked at 3.77 m/s (99%), so the gap narrows when it matters most and tracking covers the whole match. Two pieces of evidence say the gap is about how matches are played, not motor physics:

- **Motor physics checks out.** For 4522's 2024 drivetrain (L3 6.12:1, Kraken X60 without FOC, 4" wheels, 80 A stator / 40 A supply), the model gives a 5.08 m/s top speed. 4522 measured **4.9 m/s** per module on the ground ([build thread #57](https://www.chiefdelphi.com/t/team-scream-open-alliance-team-4522-and-4766-build-thread-2024/442547/57)), so the model is 3.7% high.
- **A similar simulator matched real acceleration.** 4481's simulator, the same kind of current- and traction-limited model, was 4.6% off slow-motion video of a robot accelerating ([build thread #261](https://www.chiefdelphi.com/t/frc-4481-team-rembrandts-2024-build-thread-open-alliance/441907/261)).

So 2026 robots probably fall short of free speed because the legs are short and broken up by obstacles, not because the motors can't get there. The model now applies driver caps instead of changing the motor physics (see [Drive model caps](#drive-model-caps)).

**Hypotheses** (first results from 2023 Zebra data; Einstein 2023–2026 tracking will extend them):

1. **Long, open legs reach free speed.** In 2023 (substation to grid, about 13 m) and 2024 (source to subwoofer, about 15 m), drivers spend more time at full throttle. So the speed robots hold in matches should come much closer to each robot's measured or modelled top speed than in 2026. The check is per binder robot: held speed ÷ model top speed, by year.
   - **2023 result: not supported for tall gearing.** Absolute speeds are higher than in 2026: elite 1 s held speed at 2023pncmp is 3.59 m/s, against 2.81 m/s in 2026. But robots don't approach free speed. The clearest case is 2910, the fastest robot measured. Its 2023 binder gives MK4i L3 gearing with an 18T pinion: 4.76:1, quoted at 23 ft/s, which is ≈7.1 m/s with Falcon 500s. The Zebra data shows this gearing was already in use at its March district events, not added for Champs: 2910 held up to 5.55 m/s and peaked at 5.6–5.9 m/s, above a stock L3's ≈5.0 m/s free speed, while no other robot at those events held 5 m/s more than once. Galileo has no Zebra data, so Champs itself can't be checked. Even so, 2910 held a median of 4.4–5.0 m/s per match (**62–70% of free speed**), and its best 1 s was 5.55 m/s (78%). Other elite robots peak at 3.7–3.9 m/s on the same legs, about 75–80% of a stock L3's free speed, the same fraction 254 held in 2026 qualification matches. So on 13 m legs, a taller ratio does raise the speeds actually reached: 2910's medians are about 1–1.5 m/s above the field's. But it only uses about two-thirds of the free speed it adds. 2910 was also slower at the PNW Championship (median 4.42) than at its district events (4.65–4.98), possibly because of busier fields (see [Long legs](#long-legs-615-m-elite-2023-zebra)).
   - **Across Einstein years (Parallax, 1 s held speed per robot-match, median):** 2023 **4.10 m/s** (long substation legs), 2024 **4.09** (source ↔ wing legs of about 10 m), 2026 **3.66**, 2025 **2.99** (2.3–3 m reef ↔ station legs). As a share of free speed: 1678 2023 84%, 4522 2024 91% (of measured), 254 2024 87%, 1678 2024 77%, 3061 2024 67%, 1323 2025 67%, 2910 2025 65%, 254 2026 92% (geared to 12.5 ft/s). **The speed reached is set mostly by the game's leg lengths, not by gearing.** In 2024, 254 and 4522 (about 16 ft/s) held 87–91%, and 3061's L3+ (≈19.5 ft/s) held no more speed than they did. **1690 is the exception:** geared at about 18 ft/s, it held a median of 5.03 m/s, 91% of free speed and about 0.9 m/s above the Einstein median, in every match. It was also the busiest source cycler (33 round trips, median 11.9 s). So on 10 m legs, tall gearing pays off for a robot and driver built to use it, but most elite robots didn't. A robot geared low for a short-leg game simply reaches a larger share of its free speed. That supports gearing to the game's typical leg length, as 254 did in 2026.
2. **Short, obstacle-broken cycles leave gearing traction-limited.** With 2026's short cycles and bump and trench crossings, a robot rarely reaches top speed. Lower gearing then buys nothing once acceleration is already at the traction limit (μ·m·g), so the time-optimal ratio sits where extra torque can't be used. If this holds, `bestRatio` should be flat across a wide band of ratios on 2026 legs, and sharply peaked on 2023 and 2024 legs. Gear choice by elite teams should follow suit: 254 chose ≈8.1:1 and 2056 chose L2 for 2025–2026's "short cycle distances", while 2024 Einstein robots ran about 16–19.5 ft/s (254 6.59:1, 1678 5.82:1, 3061 L3+ ≈5.36:1).
   - **Result in the model: supported.** Without caps, the model's drive time was flat on 2026 legs but steep on 2023 legs, favouring the tallest gearing. With the driver caps, it's flat on 2026 legs and flat down to about 17 ft/s on 2023 legs (see the table under [Gear ratio](#gear-ratio)). In matches, 2910's 23 ft/s substation ↔ grid legs (p25 5.5 s, median 6.45 s, n=26) weren't faster than other elite robots': 3218 had a median of 5.7 s. Elite 2023 gear choices were split: 2910 ran about 23 ft/s, and 1678 ran about 18 ft/s. Tall gearing didn't hurt on long open legs, but it didn't measurably help either, except for a very low robot that can use the speed (1690 in 2024).

### Gear ratio

**2910 geared down from 2023 to 2024 for similar cycle lengths** (2024 information from the user; there's no Zebra data and 2910 narrowly missed Einstein, so 2024 can't be measured):

| Year | Modules and gearing | Ratio | Free speed (4" wheel) | Measured |
| --- | --- | --- | --- | --- |
| 2023 | MK4i, L3 gears with a custom 18T pinion (binder) | 4.76:1 | ≈7.1 m/s, 23 ft/s (Falcon 500) | 1 s held speed 4.4–5.0 m/s median, 5.55 best |
| 2024 | MK4i and MK4n, L2+ (16T pinion), Kraken X60 | 5.90:1 | 5.41 m/s, 17.7 ft/s (5.23 m/s, 17.1 ft/s, if FOC was used) | Not tracked. Einstein 2024 robots held a median of 4.09 m/s (p90 4.66) |

The 2024 free speed (5.2–5.4 m/s) lands close to the most 2910 actually held in 2023 (5.4–5.55 m/s for 1 s). A team that had tried very tall gearing and measured itself chose to gear down to about the speed it really reached. That backs the [long-leg](#long-legs-615-m-elite-2023-zebra) finding: on full-field legs, gearing much past about 5.5 m/s of free speed buys almost nothing. For 2027 presets with long open legs, a free speed of about 17–19 ft/s (5.2–5.8 m/s) is the elite norm. Don't follow the model's push towards 20+ ft/s.

**Known elite drivetrains** (binders, public code, and build threads). All wheels are treated as 4" nominal. Team code often uses 3.85–3.9" (6328 2024: r = 1.891", 3.78"); that's an odometry calibration for tread compression and wear, not a smaller wheel. The calibrated rolling radius means real ground speed runs about 2–5% under the 4" figure. The model's 0.95 speed efficiency already absorbs this, so enter the nominal 4" ratio in the app. The exception is a wheel size taken from CAD, such as 1690's 3.75" custom wheels: use it as is. Free speed below is at 4" with no FOC unless noted:

| Team / year | Hardware | Ratio | Free speed (4") | Source |
| --- | --- | --- | --- | --- |
| 1678 / 2023 | Falcon 500 (code: 3.85") | 6.12 | ≈18.2 ft/s | Code. Software caps: 2.0 m/s scoring, 1.5 m/s loading |
| 2910 / 2023 | MK4i L3 + 18T pinion, Falcon 500 (FOC) | 4.76 | ≈23.4 ft/s | Binder and code |
| 254 / 2024 | MK4i-style, 13T pinion (code: 3.9") | 6.59 | ≈15.9 ft/s computed (Kraken). The "MK4i L3 18 ft/s" in [Gaps](#gaps-and-planned-data) doesn't match this ratio: recheck | Code |
| 1678 / 2024 | 4" wheel | 5.82 | ≈18.0 ft/s (Kraken) | Code. 110 A stator, 90 A supply |
| 6328 / 2024 | L3, Kraken FOC | 6.12 | software max 15 ft/s, 75 ft/s² | Code |
| 4522 / 2024 | L3, Kraken, no FOC | 6.12 | 16.1 ft/s; **4.9 m/s measured** | Build thread |
| 3061 / 2024 | L3+, Kraken | ≈5.36 | ≈19.5 ft/s | Open Alliance |
| 1690 / 2024 | Custom swerve, 1 Kraken X60 per module, **≈3.75" wheels** (CAD) | 5.4 | 5.54 m/s, 18.2 ft/s at 3.75" (17.6 ft/s with FOC). Model top speed 5.40 m/s. Held a median of **5.03 m/s** on Einstein | Behind the Bumpers video and CAD (from the user) |
| 2910 / 2024 | MK4i and MK4n L2+ (16T), Kraken X60 | 5.90 | 17.7 ft/s (17.1 FOC) | User |
| **1323 / 2025** | **WCP X2, X3 set with 10T pinion, Kraken X60** | **6.48** | **16.1 ft/s** | Binder (provided by user) |
| 2910 / 2025 | (code: 3.9") | 7.03 | ≈14.9 ft/s | Code. 100 A stator, 50 A supply |
| 2056 / 2025 | L2, Kraken | ≈6.75 | ≈15.5 ft/s computed; 15 ft/s quoted ("short cycle distances") | Open Alliance |
| 254 / 2026 | MK5n R1 11T, Kraken | ≈8.1 | 12.5 ft/s ("low speed, high acceleration") | Binder |
| 4414 / 2026 | Legal (4 thrust motors) | 7.67 | — | Binder |

The app's X2 table reproduces 1323's ratio exactly: X3 with 10T is 6.480:1, which is 16.16 ft/s, and the model's practical top speed is 4.80 m/s. Elite free speed in 2025 is about 15–16 ft/s, down from about 16–19.5 ft/s in 2024. The 2025 Einstein tracking will give per-robot held speed ÷ free speed for 1323 and 2910.

254 chose about 8.1:1 for "low speed, high acceleration... to minimize driving time for our average cycle length". 4414 chose 7.67:1. With the driver caps, the app's `bestRatio` on the 2026 elite legs picks **7.6:1 (13.3 ft/s)**, close to 254's choice. On 2023 substation ↔ grid legs it picks **5.95:1 (17.0 ft/s)**, where 2910 landed for 2024 (17.7 ft/s), or 4.95:1 (20.5 ft/s) with **Very low & compact**. Before the caps it picked 6.35:1 and 4.7:1 (21.5 ft/s).

Model total drive time against gear ratio, as % over the fastest ratio (default drivetrain with the normal caps: Kraken FOC, 140 lb, rest-to-rest legs at the measured distances):

| Leg set | n | Median d | Suggested ratio | 5:1 | 6:1 | 7:1 | 8:1 | 9:1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026 Parallax elite moves | 51 | 1.8 m | 7.6:1 (13.3 ft/s) | 0 | 0 | +0.1% | +0.4% | +1.0% |
| 2023pncmp Zebra, all legs ≥ 1 m | 4687 | 11.6 m | 5.95:1 (17.0 ft/s) | 0 | +0.1% | +5.6% | +13.0% | +21.2% |
| 2023pncmp Zebra, substation ↔ grid only | 2041 | 13.3 m | 5.95:1 (17.0 ft/s) | 0 | +0.1% | +7.0% | +16.1% | +25.9% |

On 2026-length legs any ratio from 5 to 9:1 is within about 1% in the model, so the gearing choice should rest on pushing and obstacle crossing, not cycle time. On 2023-length legs the model is flat down to about 17 ft/s, where the 4.5 m/s cap is reached, and penalises anything slower. That matches the elite choices of 16–19.5 ft/s in 2024.

### Traffic (2023 Zebra)

Zebra tracks all six robots, so we can measure how much nearby robots slow a leg ([traffic2023.py](../tools/action-timings/traffic2023.py)). For each of 1,913 teleop substation ↔ grid legs at 2023pncmp, count the other robots that came within 1.5 m during the leg. Then compare the leg time with the same team's median for legs in the same direction.

| Robots passing within 1.5 m | Legs | Extra time vs the team's own median (median / mean) |
| --- | --- | --- |
| No partners | 465 | −0.28 / −0.12 s |
| 1 partner | 1021 | −0.03 / +0.16 s |
| 2 partners | 427 | +0.27 / +0.46 s |
| No opponents | 833 | −0.24 / −0.09 s |
| 1 opponent | 815 | −0.02 / +0.25 s |
| 2 opponents | 249 | +0.44 / +0.63 s |

- A least-squares fit gives **+0.28 s per partner and +0.34 s per opponent** within 1.5 m (+0.42 and +0.57 s within 1 m).
- 89% of legs had someone within 1.5 m at some point, and 51% within 1 m. An average leg met 0.98 partners and 0.71 opponents, or **about 0.5 s of traffic per full-field leg**.
- So traffic is only a small part of the 1–2 s by which long legs beat the drive model. Legs with nobody nearby still run about 1.3–1.5 s over it. Most of the gap is lining up and driving style.

**In the app (Match tab).**
- Both alliances run in one event loop. Each committed cycle is recorded as timed path segments.
- Any leg that passes within 1.5 m of another robot at the same time costs both robots the measured delay on their next cycle, so which robot committed first doesn't matter.
- Opponents are placed with the game's field symmetry: mirrored (2023, 2024) or rotated 180° (2022, 2025, 2026).
- A robot parked at the leg's own start or end spot doesn't count. Station lanes and target fill penalties already cover that.
- Simulated robots drive zero-width lines between identical spots, so their paths cross more often than real ones. A 60% meet chance, calibrated on the 2023 preset match, brings traffic to **0.55 s per leg, against 0.52 s measured**.
- Resulting traffic per preset match (robots 1–3 against 2, 3, 1): 2022 0.21 s per leg (−5% score), 2023 0.55 s (−4%), 2024 0.70 s (−15%, largely because delays push notes outside amplification windows), 2025 0.12 s (−1%), 2026 0.02 s (≈0%).

### Obstacles (2026 bumps and trench)

| Measure | Value |
| --- | --- |
| Barrier crossing, uncontested, per team (Parallax) | median **1.5 s** (p25 1.4, p75 1.7). 254: 1.4 s |
| Barrier crossing with a defender in the way | median 3.45 s (p25 2.4, p75 4.2) |
| Rest-to-rest moves that cross the barrier, elite (n=18, median distance 2.55 m) | median 3.1 s (p25 2.1) |

For a 2027 obstacle crossing, model it as a leg with about +1 s over a flat leg of the same length. Add about 2 s more when it's defended.

## Action archetypes

### Shooting game pieces (2026 fuel, 15 cm balls)

| Measure | Elite value |
| --- | --- |
| Peak fire rate, most balls in 1 s (per team) | median **15 balls/s** (p25 13, p75 18). 254: 25. Best: 6800, 27 |
| 254 design target | more than 20 balls/s from feeder and shooter; empty the hopper in about 2 s; shooter spin-up under 3 s |
| Volleys of 5+ balls: duration | median 3.1 s (p25 1.5, p75 4.9) |
| Volleys of 5+ balls: balls per volley | median 12 (p25 7, p75 18, p90 28) |
| Volleys of 5+ balls: average rate | median 4.1 balls/s (p75 6.8, p90 11.2). Robots fire while still collecting, so the average is far below the peak |
| Shot distance to hub center | median 2.8 m (p10 1.8, p90 3.6) |
| Passes, 5+ balls (n=39) | median 8 balls in 2.4 s over 5.8 m |

Preset guidance for a high-volume shooter: `scoreTime` ≈ 0.6 s + pieces / 15 per load for an elite robot. Use a rate of about 8 balls/s for a good one. The 0.6 s is assumed: aim and spin-up overlap with driving.

### Collecting loose pieces from the floor (2026)

| Measure | Elite value |
| --- | --- |
| Neutral-zone visit (collecting), teleop | median **4.3 s** (p25 2.5, p75 7.0) |
| Balls taken in per match (per team) | median 232 (254: 317) |
| Own-zone visit (scoring), teleop | median 6.5 s (p25 5.3, p75 8.6) |
| Neutral → home → neutral trip | median **10.15 s** (p25 7.9, p75 14.2), n=44 |
| Zone cycles per teleop minute (per team, Parallax) | median 1.94 (p25 1.66, p75 2.28). 254: 1.94 |

### Feeder-station pickup, placement at a node, branch or reef, and floor pickup of a single piece

**2023 measured (Zebra, 2023pncmp elite top 10 by OPR, teleop).** 2024 and 2025 (coral station, reef levels) come from the Einstein run. Until then, use the existing 2025 preset's values, which are *assumed*.

A "stop" is speed under 0.5 m/s for at least 0.3 s. A "visit" merges stops in the same place less than 2 s apart, so it includes small re-alignments. Position tracking can't see the mechanism, so these are times the robot is stationary or slow at the station, not confirmed intake or score events.

| Action (2023) | Elite p25 / median / p75 (s) | All robots, median (s) | Notes |
| --- | --- | --- | --- |
| Double substation pickup (shelf, human-player placed) | stop 0.4 / **0.5** / 0.8; visit 0.4 / 0.5 / 1.0 | stop 0.7, visit 1.0 | Elite robots barely stop: 2910's median stop is 0.4 s. Re-stops are rare (median 1 stop per visit, p90 1) |
| Single substation pickup (chute) | stop 0.5 / **0.9** / 1.6; visit 0.6 / 1.5 / 2.6 | stop 0.8, visit 1.2 | Longer than the shelf: the piece drops in and has to be caught |
| Grid placement (cone or cube at a node) | stop 0.7 / **1.2** / 2.0; visit 1.1 / **1.95** / 3.0 | stop 1.2, visit 2.6 | p75 of 2 stops per visit: cones often need a re-align. The visit time is the better `scoreTime` |
| Floor pickup in midfield (single piece) | stop 0.4 / **0.6** / 1.0 | stop 0.7 | Many floor pickups happen on the move without a stop, so this is an upper-bound sample |
| Full cycle, substation → grid → substation | 15.8–16.0 / **19.3–19.8** / 29–37 | 21–23.5 | Single and double substations are about the same. Includes a 12–14 m leg each way |

**Einstein 2023 (Parallax, 14 matches, 29 teams) against the 2023pncmp elite (Zebra).** Einstein numbers are for all six robots. Parallax didn't detect the match periods in 2023 broadcasts, so the clock was inferred from robot motion ([infer_clock.py](../tools/action-timings/infer_clock.py)): auto start from the motion onset, checked against the pause after auto. It's good to about ±1.5 s. `f1m2` was dropped because of identity swaps.

| Measure (teleop, median) | Einstein 2023 (Parallax) | 2023pncmp elite (Zebra) |
| --- | --- | --- |
| Double substation stop / visit | 0.6 / 0.7 s | 0.5 / 0.5 s |
| Single substation stop / visit | 0.9 / 1.1 s | 0.9 / 1.5 s |
| Grid stop / visit | 0.8 / 1.3 s | 1.2 / 1.95 s |
| Cycle, substation → grid → substation | 20.3–21.5 s (p25 15.6–17.2) | 19.3–19.8 s (p25 15.8–16.0) |
| Leg, substation ↔ grid (12.4–13.8 m) | 5.9–7.0 s | 6.2–6.8 s |
| 1 s held speed, per robot-match (4414's 2023 drive excluded) | **4.10 m/s** (p90 4.60) | 3.59 m/s (p90 4.32) |

- **The two sources agree on cycles, legs and substation times.** That's an independent check on both the Zebra analysis and Parallax tracking.
- **Grid times read shorter on Parallax.** Position jitter (≈0.25 m) pushes apparent speed over the 0.5 m/s stop threshold and splits stops, so Parallax stop times are biased short. Use the Zebra grid numbers (1.2 s stop, about 2 s visit) for presets.
- **Einstein robots drive faster:** a median of 4.10 m/s against 3.59. 1678 held 4.66 m/s, which is 84% of its ≈5.55 m/s (18.2 ft/s) free speed. Others: 870 4.60, 125 4.44, 1323 4.34. 4414 held 4.48, but its 2023 drive is excluded (more than 4 thrust motors).
- **Don't take path length from Parallax.** Jitter inflates it: path ÷ straight-line distance is about 1.3 on Parallax, against 1.12 on Zebra.

**Pieces scored per match (2023pncmp, from TBA, not tracking).** This is component OPR on each alliance's teleop game piece count (end-of-match count minus auto), over 200 qualification alliance-matches:

| Group | Teleop pieces per match, median |
| --- | --- |
| Elite top 10 | **7.0** (range 5.3–8.4; 2521 8.4, 1318 7.8, 2910 7.7) |
| All teams | 4.8 |
| Non-elite | 4.3 |

7 pieces in 135 s of teleop is one every 19.3 s, which agrees with the measured elite cycle median of about 19.5 s. Don't count placements from position tracking. Stops in the grid area correlate only weakly with pieces scored (r = 0.25 per alliance), because driving through or defending in the community also registers.

**2025 measured (Einstein, Parallax, 16 matches, 26 teams, teleop).** Regions are in the alliance frame: the reef is a ring 0.85–1.95 m from its centre, a coral station is within 1.1 m of its corner, and the barge net is a band of x between 6.9 and 8.4 m. Dwell is the time inside a region, and "slow" is the part of it under 0.5 m/s. Parallax jitter biases slow times short (see the 2023 comparison), so prefer the dwell numbers.

| Action (2025) | p25 / median / p75 (s) | Notes |
| --- | --- | --- |
| Coral station pickup (dwell) | 0.8–1.1 / **1.3–1.5** / 1.7–2.2 | slow part median 0.4–0.6 s. Human-player chute feed |
| Reef placement (dwell in the ring) | 1.0 / **1.8** / 2.7 | slow part median 0.7 s. Includes lining up on a branch and moving between levels |
| Barge net (algae shot) | 0.9 / **1.7** / 2.9 | |
| Processor | 0.5 / 0.6 / 0.9 (n=31) | Rarely used on Einstein |
| Cycle, coral station → reef → coral station | 5.1–6.0 / **7.9–8.2** / 10.6–13.3 | n=239. Legs are only about 2.3–3 m between region edges |
| Leg, reef ↔ coral station (region edge to edge) | about 1.0–1.4 s for 2.3–3.0 m, peak speed 3.1–3.4 m/s | Not rest-to-rest, so don't compare these directly with the model's leg times |

**2024 measured (Einstein, Parallax, 15 matches, 25 teams, teleop).** The match clock was read from the scoreboard by Parallax's OCR. Regions are in the alliance frame: the source is x > 14.6 m, y < 1.8 m; the subwoofer is within 1.7 m of the speaker; the amp is a 1.4 × 1.2 m box in front of it; the stage is within 1.9 m of its centre. Most Einstein robots shot from range in the wing, not at the subwoofer, so a source cycle is measured as a round trip: leave the source, enter the wing (x < 5.9 m), return to the source ([cyc2024.py](../tools/action-timings/cyc2024.py)).

| Action (2024) | p25 / median / p75 (s) | Notes |
| --- | --- | --- |
| Source pickup (dwell) | 0.5 / **0.8** / 1.3 (n=403) | Slow part median 0 s: robots take the note while still moving. Human-player chute feed |
| Centre-line note pickup (dwell) | 0.3 / **0.5** / 0.8 (n=548) | Floor pickup on the move |
| Subwoofer shot (dwell) | 0.7 / **1.4** / 2.7 (n=277) | Includes waiting and defence near the speaker |
| Amp placement (dwell) | 0.5 / **0.9** / 1.5 (n=179) | |
| Time in the wing per visit on a source cycle | 2.6 / **4.2** / 7.7 (n=294) | Shooting from range, lining up and traffic |
| Round trip, source → wing → source | 10.4 / **13.4** / 18.4 (p10 8.7, n=118) | Per team: 7028 11.0, 1690 11.9 (33 trips), 4522 12.4, 254 14.6, 6328 17.7 |
| Leg, source ↔ stage edge (8.9–9.9 m, region edge to edge) | 2.2 / **2.7–2.85** / 3.0–4.1 | Peak speed median 5.1–5.25 m/s. Not rest-to-rest |
| Leg, centre line ↔ source (about 6.2 m) | 1.8 / **2.1–2.3** / 3.6–4.3 | Peak speed median 4.5 m/s |

Preset guidance for a long-leg shooting game (2024-like): `pickupTime` ≈ 0.8 s at a chute while moving, `scoreTime` ≈ 1.4 s at a fixed shooting spot or about 1 s for a shot on the move, and legs of about 10 m each way. Elite Einstein robots complete a source round trip in about 13 s median, and the best quartile in about 10 s.

Preset guidance for a short-cycle feeder-to-node game (2025-like): `pickupTime` ≈ 1.3 s at a chute, `scoreTime` ≈ 1.8 s at a multi-level node, and the drive model's short legs (accurate below 6 m). Elite Einstein robots cycle in about 8 s median, and the best quartile in 5–6 s.

Preset guidance for a feeder-to-node game: for an elite robot, use `pickupTime` ≈ 0.5 s at a human-player shelf and ≈ 1.0 s at a chute or drop feeder. Use `scoreTime` ≈ 1.2 s for a single precise placement, or ≈ 2 s when pieces need orientation (cones). Use the [long-leg rule](#long-legs-615-m-elite-2023-zebra) for full-field legs. Check: 0.5 + 2.0 + 2 × (model 4.6 s + 1–2 s) ≈ 14–16 s of pure work, against a measured elite p25 cycle of about 16 s. The rest is traffic and waiting at the station.

**Binder targets against measured times (2910, 2023):** 2910 designed for an arm move from stowed to any level in under 1 s (0.5 s goal) and auto-align with auto-eject at the grid. Measured at 2023pncmp, its grid stop had a median of 1.2 s (p75 2.1) and a visit 2.3 s, and its double substation stop had a median of 0.4 s. So the mechanism target, about 0.5 s, is roughly 40% of the measured stationary time at the node. The rest is final alignment and drive-in. For a preset, `scoreTime` ≈ 2–2.5 × the team's quoted mechanism time is a reasonable rule.

## Endgame

| Measure | Value |
| --- | --- |
| 254 design targets (2026) | Level 1 auto climb under 2 s; Level 3 endgame climb under 6 s |
| Elite: time before match end that robots settle at the tower (arrive and stay within 0.6 m) | median **5.3 s** (p25 3.9, p75 8.2), n=17 |
| All robots, same measure | median 5.1 s (p90 14.8), n=119 |
| Einstein 2024 (Parallax), all robots: time before match end that robots settle on the stage (within 1.9 m of its centre) | median **5.2 s** (p25 4.3, p75 9.5), n=27. Robots elsewhere at the end: median 4.3 s, n=8 |
| 2023pncmp (Zebra), all robots: time before match end that robots settle on the charge station | median **10.9 s** (p25 7.4, p75 14.5), n=304 |
| 2023pncmp: grid → charge station mount, elite | median 1.6 s for about 1.1 m (p25 1.0). Robots stop and re-stop on the station: median 2 stops, stop median 1.4 s |

The 2023 charge station is a shared balance, so robots commit earlier (about 11 s before the end) than for an individual climb. Allow about 8–11 s of `leaveAt` margin for a multi-robot balancing task.

The settle time is an upper bound on how long climbs take, because robots that climb early also sit still. It agrees with 254's target of under 6 s for Level 3. For a 2027 multi-level climb, use `executeTime` ≈ 2 s for a simple level, 4–6 s for a high-level climb by an elite robot, and `leaveAt` so it arrives about 6 s before the end.

## Scaling to non-elite robots

Measured on the same 2026 data (all robots against elite):

- Zone trips: the same median (10.2 s all, 10.15 s elite). Elite robots carry and fire far more per trip. Scale **pieces per cycle and fire rate**, not drive time.
- Volley rate: 3.8 balls/s for all robots, 4.1 for elite. Elite peak rates (15 balls/s, per team) are the separator.
- Rest-to-rest moves of 1–2 m: 1.3 s median for all robots, 1.4 s for elite. Driving isn't what separates elite robots on short legs.
- 2023pncmp (Zebra): 1 s held speed is the same for elite and all robots (3.59 against 3.55 m/s). Elite robots win on **station time**: a 0.5 s double substation stop against 0.7 s, a 1.95 s grid visit against 2.6 s, and a median cycle of 19.5 s against 21–23.5 s. They also score more: 7.0 teleop pieces per match (component OPR) against 4.3 for non-elite teams. The slowest teams' substation ↔ grid legs took 9.4–9.5 s median, against 6.2–6.7 s for elite robots.

## Real robots on Einstein (2023–2026 check)

Each Einstein team is built two ways and every Einstein match (15/15/16/16) is run through the Match simulator.

- **Division version.** Cycle time is fitted so that a solo sim reproduces the team's division component OPRs (pieces per target, auto, endgame rates), with the known drivetrains.
- **Tracking version.** Cycle time is the median cycle measured from Einstein video. This version is fitted to the same matches it is tested on.

Scores are compared with the actual alliance score less fouls, and with the usual baseline, the sum of the three teams' division OPRs (less fouls). Traffic is on unless noted. In 2026 each side gets its real hub-shift schedule.

| Year | Model | r | MAE | Bias | Winner |
|---|---|---|---|---|---|
| 2023 | OPR sum | 0.38 | 16 | −4 | 11/15 |
| 2023 | Sim, division | 0.16 | 45 | −45 | 9/15 |
| 2023 | Sim, tracking | 0.34 | 27 | −23 | 8/15 |
| 2024 | OPR sum | 0.18 | 22 | +3 | 6/15 |
| 2024 | Sim, division | 0.50 | 41 | −40 | 8/15 |
| 2024 | Sim, tracking | **0.70** | 27 | −24 | 10/15 |
| 2025 | OPR sum | 0.54 | 26 | +17 | 9/16 |
| 2025 | Sim, division | 0.60 | 26 | −16 | 12/16 |
| 2025 | Sim, division, no traffic | 0.63 | 21 | −9 | 12/16 |
| 2025 | Sim, tracking | 0.52 | 28 | −17 | 10/16 |
| 2026 | OPR sum | 0.17 | 169 | +153 | 13/16 |
| 2026 | Sim, division | 0.16 | 159 | +144 | 10/16 |
| 2026 | Sim, tracking | 0.09 | 233 | +224 | 10/16 |

Einstein alliances are all elite, so the spread between them is small and r is low for every model, including OPR. The biases are the useful signal:

- **2025 works.** The sim beats the OPR sum on r and on winners (12/16 against 9/16). The remaining bias is about one missed cycle per robot.
- **2024: roles, amplification and defense.** With each robot playing its Einstein role, the tracking robots correlate at r 0.70. With the bias removed, their average error is 14 points against 22 for the OPR sum. Three model changes got there:
  - **Roles from tracking** (`tools/real-robots/roles2024.py`). Every Einstein robot is classified from its teleop positions:

    | Role | How it's detected | Teams | How the sim plays it |
    |---|---|---|---|
    | Defense | ≥ 85% of teleop in its own wing, < 4 scoring visits a match | 294, 321 | defends its median spot |
    | Wing cycler | ≥ 60% in its own wing, ≥ 5 scoring visits | 1678, 254, 4481, 987, 5813, 4476, 9483 | a score every 3.4–5.8 s |
    | Feeder | ≥ 5 source visits, < 3 scoring visits | 1323, 4206, 4613, 7028, 9072, 6328, 78 and others | lobs source → wing every 5.4–9.2 s |
    | Hybrid | the rest | 1690, 4522, 604, 2590, 1477 | source → speaker/amp |

    The tracking version fits each feeder's and wing cycler's speed to its measured loop time. The division version keeps its qualification-fitted speed, which is why it sits 40 low: feeders and defenders produce no points of their own, and qualification speeds make the passing loop slow. The original "tracking" cycle times came from source and centre-line visits only, because the 2024 regions had no wing, so they missed wing cycles entirely.
  - **Staged amplify** (game rule). A charged amplification stays banked until a robot that lines up for it reaches the speaker with a note, and opens as that note scores. Before, it opened on the second amp note and only about one note landed per window. Robots play by state: shoot amplified when a bank is waiting or a window is open; otherwise amp.
  - **Defense at a choke point** (new robot option). A defender guards a spot where the opponents already have traffic, and every opposing cycle whose route passes within the radius pays a delay. 294 and 321 sat at (4.1, 1.2) m in their own frame: between a stage leg and the wall, on the opponents' route to and from their source. Opposing feeders' source loops against them were a median of about +2 s, so the delay is 2 s with a 1.5 m radius. Defended alliances lose about 25 s of cycling a match. Turning the delay off drops the tracking robots' r from 0.70 to 0.41.
  - Sim per alliance (tracking robots): 8.5 amp, 10.7 amplified, 2.7 plain notes, against 9, 13.2 and 1.4 real. The rest of the bias is auto (5 notes against 6.6, the same playoff uplift as 2023) and about 2.5 amplified notes a match.
  - Tried and rejected before roles were added: a human-player wait after the first robot lines up; holding a late note for the next bank; one dedicated amp robot per alliance. All scored worse.

- **2023: Einstein teams outperform their qualification pieces.** Division component OPRs give an alliance about 3 auto and 18 teleop pieces; Einstein alliances scored 4.9 and 25.7. The OPR total still lands because links and charge points are folded into each team's number. The sim builds links from pieces, so it is low by 20 links points as well. The tracking version (23.5 teleop pieces) gets closer. The preset also lacks the midfield floor source many teams fed from.
- **2026: everything overpredicts.** Einstein scored 30% below the quals OPR of the same teams (defense, fuel supply, hub shifts). The sim tracks the OPR sum, so it is not a sim-specific error. The tracking version overpredicts more because its cycle times come from the least-defended stretches.
- **Traffic** costs 4–10 points per alliance and doesn't change r. In 2025 it moves the bias the wrong way. The 2023 Zebra traffic rates may be too high for a game with less crossing.

Design implication: build presets from cycle times and piece counts, but expect elite playoff alliances to beat qualification-derived rates in games with strong alliance-level synergy (2023 links, 2024 amplification) and to fall short in games where defense is effective (2026).

## Gaps and planned data

| Action | Source | Status |
| --- | --- | --- |
| Feeder-station pickup with a wall stop (2023 double and single substations, 2025 coral station) | 2023: Zebra and Einstein. 2025: Einstein | Done |
| Placement at a fixed node: 2023 grid, 2025 reef levels 1–4 | 2023: Zebra and Einstein. 2025: Einstein | Done. Reef level isn't separable from position, so the reef time is pooled over levels |
| Speaker or amp scoring (2024) | Einstein 2024 | Done: dwell times and source round trips. Shots from range aren't separated from other wing time |
| Long legs, 6–15 m: top-speed cap validation | 2023: Zebra (done). Einstein 2023–2025 | Done: driver caps added to the model (normal 4.5 m/s / 6 m/s², very low & compact 5.5 m/s / 8 m/s²). Full-field legs still run about +1 s (p25) to +1.85 s (median) over the model, from lining up and traffic |
| Drive validation against binder ratios | 254 (2024 MK4i L3 18 ft/s; 2025 X2i X1 10T 13.2 ft/s), 1678 and 2910 binders | 2910 2023 done (62% of free speed held). Einstein 2024: 1690 91%, 4522 91%, 254 87%, 1678 77%, 3061 67%. 2025: 1323 67%, 2910 65%. 2026: 254 92% |
| Charge-station balance (2023), stage climb (2024), cage/barge (2025) | 2023: Zebra settle time (done). Einstein 2023–2025 | 2024 stage settle done (5.2 s before end). 2025 pending |
| Parallax accuracy against Zebra ground truth | A Parallax run on a 2023pncmp match video, compared with its Zebra track | Possible: needs a calibration for the PNW venue |
| Einstein 2025 | Same run | Done: 16/16 matches, periods detected |
| Einstein 2023 | Same run | Done: 14 of 15 matches usable (clock inferred from motion) |
| Einstein 2024 | Same run | Done: 15/15 matches. The main camera was recalibrated with masks and a full-frame crop so Parallax could read the scoreboard clock (the corner cameras were unusable) |
| Einstein 2026 (not on the Parallax site) | Same run | Done: 16/16 matches tracked. Held speed added; zone and cycle analysis to follow |

## Reproducing

The scripts are in [tools/action-timings/](../tools/action-timings/) and aren't part of the app. They were run against the Parallax public JSON. Match files came from `https://parallax.team2102.org/data/events/<event>/matches/<match>.json`, and event tables from `.../data/events/<event>/event.json`.

```bash
python3 -I tools/action-timings/analyze.py <data_dir> out.json   # data_dir: <event>.event.json + <event>/<match>.json
node tools/action-timings/validate.ts out.json "$PWD/src/physics.ts"
```

`analyze.py` currently has 2026 zones and field size hard-coded. Each new season needs its own zone and location definitions.

- Positions are converted to alliance perspective (2026 is rotationally symmetric: `x' = 16.541 − x`, `y' = 8.069 − y` for red).
- Velocity comes from a ±2-sample linear fit.
- Zones: own `x < 3.729`, neutral `5.522–11.019`, with a dwell of at least 1 s.
- Match time: auto from the `auto` phase start at 60 fps; teleop = 20 s + time since `teleop` start.

### 2023 Zebra data

Fetch `https://www.thebluealliance.com/api/v3/match/<match>/zebra_motionworks` for each match of `2023pncmp` into one directory (a TBA API key is needed). Then:

```bash
python3 -I tools/action-timings/zebra_to_compact.py <zebra_dir> <compact_dir>            # feet → WPILib metres, synthetic clock
python3 -I tools/action-timings/zebra2023_stops.py <compact_dir> stops.json 2910 2521 1318 3218 2930 955 3663 4131 2811 2046
python3 -I tools/action-timings/einstein_analyze.py <compact_dir> regions.json         # held speed, endgame settle
node tools/action-timings/check2023.ts stops.json out.json "$PWD/src/physics.ts"     # legs vs model, gear-ratio flatness
```

`zebra2023_stops.py` takes the elite team list as arguments. `einstein_analyze.py` also reads Parallax compact replays (from the Einstein run) in the same format.

### Real robots on Einstein

```bash
python3 -I tools/real-robots/fetch_tba.py <tba_dir>     # from the repo root; TBAKEY in .env
python3 -I tools/real-robots/build_specs.py <tba_dir> tools/action-timings/einstein_analyze.py <spec_dir> 2023=<compact_dir> 2024=... 2025=... 2026=...
REAL_SPECS=<spec_dir> npx vitest run --config tools/real-robots/vitest.config.ts calibrate    # writes src/data/real/<year>.json (REAL_YEARS=2024 for one year)
npx vitest run --config tools/real-robots/vitest.config.ts correlate                          # /tmp/realdata/correlate.txt
Y=2024 npx vitest run --config tools/real-robots/vitest.config.ts breakdown                   # per-category sim scores for one year
```

`roles2024.py` writes `roles2024.json` into the spec directory before calibration:

```bash
python3 -I tools/real-robots/roles2024.py <2024_compact_dir> <spec_dir>/roles2024.json
```

Recipes (which preset sources, targets and endgames each year maps onto, the known drivetrains, and the 2024 roles) are in `tools/real-robots/recipes.ts`. The app loads the results as the "Einstein final — real robots" presets.
