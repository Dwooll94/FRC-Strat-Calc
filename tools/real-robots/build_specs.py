"""Per-team specs for the Einstein teams of 2023-2026, for real-robot presets and the Einstein correlation check.

usage: python3 -I build_specs.py <tba_dir> <einstein_analyze.py> <out_dir> [2023=<compact_dir> 2024=... ]

- Division version: component OPRs (least squares over the team's Championship division quals) for pieces by target,
  plus per-robot rates (mobility, auto/endgame climb) straight from the division breakdowns.
- Tracking version: cycle times, dwell at pickup/score regions, cycles per match and endgame timing from the team's
  own Einstein tracking (compacted Parallax replays).
- Einstein matches: lineups, actual score less fouls, and (2026) which hub shifts each alliance had active.
"""
import json, math, os, sys, statistics as st
from collections import defaultdict
import numpy as np

TBA, EA, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
COMPACT = dict(a.split('=', 1) for a in sys.argv[4:])
ea_src = open(EA).read()
ea = {}
ea = {'math': math, 'st': st, 'defaultdict': defaultdict, 'json': json}
exec(ea_src[ea_src.index('YEARS = {'):ea_src.index('out = {"years"')], ea)
load = lambda name: json.load(open(os.path.join(TBA, name)))

CONE_NODES, CUBE_NODES = (0, 2, 3, 5, 6, 8), (1, 4, 7)


def alliance_metrics(year, b):
    """Per-alliance quantities to attribute to teams (component OPR)."""
    m = {}
    if year == 2023:
        a, f = b['autoCommunity'], b['teleopCommunity']
        for row, nm in (('T', 'top'), ('M', 'mid')):
            for kind, nodes in (('Cone', CONE_NODES), ('Cube', CUBE_NODES)):
                m[f'auto_{nm}{kind}'] = sum(1 for i in nodes if a[row][i] != 'None')
                m[f'tele_{nm}{kind}'] = sum(1 for i in nodes if f[row][i] != 'None' and a[row][i] == 'None')
        m['auto_hybrid'] = sum(1 for x in a['B'] if x != 'None')
        m['tele_hybrid'] = sum(1 for i, x in enumerate(f['B']) if x != 'None' and a['B'][i] == 'None')
    elif year == 2024:
        m['auto_speaker'] = b['autoSpeakerNoteCount']; m['auto_amp'] = b['autoAmpNoteCount']
        m['tele_speaker'] = b['teleopSpeakerNoteCount'] + b['teleopSpeakerNoteAmplifiedCount']; m['tele_amp'] = b['teleopAmpNoteCount']
        m['trap'] = sum(1 for k in ('trapCenterStage', 'trapStageLeft', 'trapStageRight') if b.get(k))
    elif year == 2025:
        def lv(reef):
            return [sum(1 for v in reef[r].values() if v) for r in ('topRow', 'midRow', 'botRow')] + [reef.get('trough', 0)]
        a, f = lv(b['autoReef']), lv(b['teleopReef'])
        for i, nm in enumerate(('L4', 'L3', 'L2', 'L1')):
            m[f'auto_{nm}'] = a[i]; m[f'tele_{nm}'] = max(0, f[i] - a[i])
        m['net'] = b['netAlgaeCount']; m['processor'] = b['wallAlgaeCount']
    elif year == 2026:
        h = b['hubScore']; m['auto_fuel'] = h['autoCount']; m['tele_fuel'] = h['teleopCount']
    m['score'] = b['totalPoints'] - b['foulPoints']
    return m


def robot_fields(year, b, i):
    """Per-robot outcomes (position i = 1..3)."""
    r = {}
    if year == 2023:
        r['mobility'] = b[f'mobilityRobot{i}'] == 'Yes'
        acs = b[f'autoChargeStationRobot{i}']; ecs = b[f'endGameChargeStationRobot{i}']
        r['auto_engaged'] = acs == 'Docked' and b['autoBridgeState'] == 'Level'
        r['auto_docked'] = acs == 'Docked' and b['autoBridgeState'] != 'Level'
        r['end_engaged'] = ecs == 'Docked' and b['endGameBridgeState'] == 'Level'
        r['end_docked'] = ecs == 'Docked' and b['endGameBridgeState'] != 'Level'
        r['end_park'] = ecs == 'Park'
    elif year in (2024, 2025):
        r['mobility'] = b[f'autoLineRobot{i}'] == 'Yes'
        e = b[f'endGameRobot{i}']
        if year == 2024:
            r['end_onstage'] = e in ('StageLeft', 'StageRight', 'CenterStage'); r['end_park'] = e == 'Parked'
        else:
            r['end_deep'] = e == 'DeepCage'; r['end_shallow'] = e == 'ShallowCage'; r['end_park'] = e == 'Parked'
    elif year == 2026:
        r['auto_tower'] = b[f'autoTowerRobot{i}'] not in ('None', None)
        e = b[f'endGameTowerRobot{i}']
        for lv in (1, 2, 3):
            r[f'end_L{lv}'] = e == f'Level{lv}'
    return r


def coprs(matches, teams):
    """Least-squares component OPR over qualification alliances; returns {metric: {team: value}}."""
    idx = {t: k for k, t in enumerate(teams)}
    rows, ys = [], defaultdict(list)
    for mt in matches:
        if mt['comp_level'] != 'qm' or not mt.get('score_breakdown'):
            continue
        for al in ('red', 'blue'):
            tk = mt['alliances'][al]['team_keys']
            if any(t not in idx for t in tk):
                continue
            row = np.zeros(len(teams)); row[[idx[t] for t in tk]] = 1
            rows.append(row)
            for k, v in alliance_metrics(YEAR, mt['score_breakdown'][al]).items():
                ys[k].append(v)
    A = np.array(rows)
    out = {}
    for k, y in ys.items():
        x, *_ = np.linalg.lstsq(A, np.array(y, float), rcond=None)
        out[k] = {t: float(x[idx[t]]) for t in teams}
    return out


def tracking(year, path, teams):
    """Per-team Einstein tracking stats."""
    yr = ea['YEARS'][year]; regs = ea['REGIONS'][year]; dur = yr['auto'] + yr['teleop']
    per = defaultdict(lambda: defaultdict(list))
    for fn in sorted(os.listdir(path)):
        rec = json.load(open(os.path.join(path, fn)))
        by, why = ea['tracks'](rec, yr, year)
        if by is None:
            continue
        for (team, al), pts in by.items():
            if team not in teams:
                continue
            P = per[team]
            P['matches'].append(rec['match_key'])
            visits, cur = [], None
            for i, (t, x, y, vis) in enumerate(pts):
                r = next((rg for rg in regs if ea['inside'](rg, x, y)), None)
                name = r[0] if r else None
                if cur and (name != cur['name'] or t - cur['t1'] > 1.0):
                    visits.append(cur); cur = None
                if name and cur is None:
                    cur = {'name': name, 'kind': r[1], 't0': t, 't1': t}
                if cur:
                    cur['t1'] = t
            if cur:
                visits.append(cur)
            visits = [v for v in visits if v['t1'] - v['t0'] >= 0.3 and v['t0'] > yr['auto'] + 1 and v['t1'] < dur - 0.5]
            last, scored, ncyc = None, False, 0
            for v in visits:
                P['dwell_' + v['kind']].append(v['t1'] - v['t0'])
                P['dwell_' + v['name']].append(v['t1'] - v['t0'])
                if v['kind'] == 'pickup':
                    if last is not None and scored:
                        P['cycle'].append(v['t0'] - last['t0']); ncyc += 1
                        P['cycle_' + last['name']].append(v['t0'] - last['t0'])
                    last, scored = v, False
                elif v['kind'] == 'score':
                    scored = True
            P['cycles_per_match'].append(ncyc)
            P['pickups'].extend(v['name'] for v in visits if v['kind'] == 'pickup')
            end = [p for p in pts if p[0] >= dur - 3]
            if len(end) >= 5:
                fx = st.median(p[1] for p in end); fy = st.median(p[2] for p in end)
                reg = next((rg[0] for rg in regs if rg[1] == 'endgame' and ea['inside'](rg, fx, fy)), None)
                settle = next((p[0] for p in reversed(pts) if math.hypot(p[1] - fx, p[2] - fy) > 0.6), None)
                if reg and settle is not None:
                    P['endgame_settle'].append(dur - settle)
    out = {}
    for team, P in per.items():
        med = lambda k: round(st.median(P[k]), 2) if P.get(k) else None
        picks = defaultdict(int)
        for n in P['pickups']:
            picks[n] += 1
        out[team] = {'matches': len(P['matches']), 'cycle': med('cycle'), 'cycles_per_match': med('cycles_per_match'),
                     'dwell_pickup': med('dwell_pickup'), 'dwell_score': med('dwell_score'),
                     'dwell': {k[6:]: med(k) for k in P if k.startswith('dwell_') and k not in ('dwell_pickup', 'dwell_score')},
                     'cycle_by_pickup': {k[6:]: med(k) for k in P if k.startswith('cycle_') and k != 'cycles_per_match'},
                     'pickup_share': {k: round(v / max(1, len(P['pickups'])), 2) for k, v in picks.items()},
                     'endgame_settle': med('endgame_settle')}
    return out


os.makedirs(OUT, exist_ok=True)
for YEAR in (2023, 2024, 2025, 2026):
    evs = load(f'{YEAR}_events.json')
    ein = load(f"{evs['einstein'][0]}_matches.json")
    ein_teams = sorted({t for m in ein for al in ('red', 'blue') for t in m['alliances'][al]['team_keys']}, key=lambda t: int(t[3:]))
    spec = {}
    for dv in evs['divisions']:
        dteams = load(f'{dv}_teams.json')
        mine = [t for t in ein_teams if t in dteams]
        if not mine:
            continue
        dm = load(f'{dv}_matches.json')
        C = coprs(dm, dteams)
        rob = defaultdict(lambda: defaultdict(list))
        for mt in dm:
            sb = mt.get('score_breakdown')
            if not sb or mt['comp_level'] != 'qm':
                continue
            for al in ('red', 'blue'):
                for i, t in enumerate(mt['alliances'][al]['team_keys'], 1):
                    if t in mine:
                        for k, v in robot_fields(YEAR, sb[al], i).items():
                            rob[t][k].append(1.0 if v else 0.0)
        for t in mine:
            spec[t] = {'team': int(t[3:]), 'division': dv,
                       'copr': {k: round(v[t], 3) for k, v in C.items() if k != 'score'},
                       'opr': round(C['score'][t], 2),
                       'rates': {k: round(sum(v) / len(v), 3) for k, v in rob[t].items()},
                       'quals': len(next(iter(rob[t].values()), []))}
    trk = tracking(YEAR, COMPACT[str(YEAR)], {int(t[3:]) for t in ein_teams}) if str(YEAR) in COMPACT else {}
    for t in spec:
        spec[t]['tracking'] = trk.get(spec[t]['team'])
    matches = []
    for m in sorted(ein, key=lambda m: m['key']):
        sb = m.get('score_breakdown')
        if not sb:
            continue
        row = {'key': m['key'], 'red': [int(t[3:]) for t in m['alliances']['red']['team_keys']],
               'blue': [int(t[3:]) for t in m['alliances']['blue']['team_keys']],
               'actual': {al: sb[al]['totalPoints'] - sb[al]['foulPoints'] for al in ('red', 'blue')},
               'components': {al: alliance_metrics(YEAR, sb[al]) for al in ('red', 'blue')}}
        if YEAR == 2026:
            row['activeShifts'] = {al: [k for k in (1, 2, 3, 4) if sb[al]['hubScore'][f'shift{k}Count'] > 0] for al in ('red', 'blue')}
        matches.append(row)
    json.dump({'year': YEAR, 'teams': list(spec.values()), 'matches': matches}, open(os.path.join(OUT, f'{YEAR}.json'), 'w'), indent=1)
    print(YEAR, 'teams', len(spec), 'with tracking', sum(1 for s in spec.values() if s['tracking']), 'matches', len(matches))
