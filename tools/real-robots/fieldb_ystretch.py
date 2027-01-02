"""Einstein field B (even semifinals + f1m1; 2024 and 2026 alternate two fields): a manual calibration can squeeze
the side nearest the camera (2024: robots top out at y ~7.1 m instead of ~8.2 m) and read ~0.25 m high at the far wall.
Map y linearly so each field-B match's 1st and 99th percentiles of y match the field-A matches' medians. (A stretch
pivoting on y = 0 kept the far-wall offset and scaled it up, pushing the far-side source out of its region.)

Reruns whose match clock wasn't read (no periods) borrow the periods of an earlier run of the same match
(same video file, so the same frame numbers).

usage: python3 -I fieldb_ystretch.py <compact_in_dir> <compact_out_dir> [<earlier_compact_dir_for_periods>]
"""
import json, glob, os, sys, statistics as st
FIELD_B = {'sf2m1', 'sf4m1', 'sf6m1', 'sf8m1', 'sf10m1', 'sf12m1', 'f1m1'}
src, dst = sys.argv[1], sys.argv[2]
prior = sys.argv[3] if len(sys.argv) > 3 else None
os.makedirs(dst, exist_ok=True)
q = lambda v, p: sorted(v)[min(len(v) - 1, int(p * len(v)))]
files = sorted(glob.glob(os.path.join(src, '*.json')))
match = lambda f: os.path.basename(f)[:-5].split('_')[-1]
ys = lambda f: [s[4] for s in json.load(open(f))['samples']]
lo = st.median(q(ys(f), .01) for f in files if match(f) not in FIELD_B)
hi = st.median(q(ys(f), .99) for f in files if match(f) not in FIELD_B)
print('field A median p1 / p99 y: %.2f / %.2f m' % (lo, hi))
for f in files:
    r = json.load(open(f))
    if match(f) in FIELD_B:
        b1, b99 = q([s[4] for s in r['samples']], .01), q([s[4] for s in r['samples']], .99)
        k = (hi - lo) / (b99 - b1)
        r['samples'] = [[a, b, c, x, lo + (y - b1) * k, v] for a, b, c, x, y, v in r['samples']]
        r['y_map'] = {'scale': round(k, 4), 'from_p1': round(b1, 3), 'to_p1': round(lo, 3)}
        print(match(f), 'y = %.2f + (y - %.2f) x %.3f' % (lo, b1, k))
    if not r.get('periods') and prior and os.path.exists(os.path.join(prior, os.path.basename(f))):
        old = json.load(open(os.path.join(prior, os.path.basename(f))))
        if old.get('periods') and abs(old['source_fps'] - r['source_fps']) < 1e-6:
            r['periods'] = old['periods']
            print(match(f), 'periods from', old['replay_id'][:8])
    json.dump(r, open(os.path.join(dst, os.path.basename(f)), 'w'))
