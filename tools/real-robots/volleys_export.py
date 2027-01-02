"""Run on the scorer host: export 2026 Einstein volleys + per-robot point attribution (latest replay per match).
usage: volleys_export.py <replays_dir> <manifest.tsv> <out.json>"""
import json, gzip, os, sys
replays, manifest, out = sys.argv[1:4]
latest = {}
for line in open(manifest):
    p = line.rstrip('\n').split('\t')
    if len(p) >= 2 and p[1].strip():
        latest[p[0]] = p[1].split()[0]
res = {}
for key, rid in sorted(latest.items()):
    try:
        d = json.load(gzip.open(os.path.join(replays, rid, 'floor_fuel.json.gz')))
    except Exception as e:
        print('skip', key, e); continue
    pa = d.get('point_attribution') or {}
    res[key] = {
        'replay_id': rid,
        'volleys': [{k: v.get(k) for k in ('robot', 'alliance', 'action', 't_start', 't_end', 'mean_pos_alliance', 'attributed_points', 'balls_counted')} for v in d.get('volleys', [])],
        'robots': {t: {k: r.get(k) for k in ('alliance', 'auto_points', 'teleop_points', 'total_points', 'shooting_s', 'passing_s', 'method_points')} for t, r in (pa.get('robots') or {}).items()},
        'alliance_totals': pa.get('alliance_totals'),
        'method_totals': pa.get('method_totals'),
    }
json.dump(res, open(out, 'w'))
print('matches', len(res))
