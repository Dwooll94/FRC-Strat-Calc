"""Component OPR from a TBA /event/<key>/matches dump (qualification matches only).

usage: python3 -I component_opr.py <matches.json> <breakdown_field> [minus_field]
e.g.   python3 -I component_opr.py matches.json teleopGamePieceCount autoGamePieceCount
"""
import json, sys

data = json.load(open(sys.argv[1]))
field, minus = sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else None)
rows = []
for x in data:
    if x["comp_level"] != "qm" or not x.get("score_breakdown"):
        continue
    for c in ("red", "blue"):
        b = x["score_breakdown"][c]
        rows.append((x["alliances"][c]["team_keys"], b[field] - (b[minus] if minus else 0)))
teams = sorted({t for r in rows for t in r[0]})
ix = {t: i for i, t in enumerate(teams)}
n = len(teams)
M = [[0.0] * (n + 1) for _ in range(n)]
for ts, y in rows:
    for a in ts:
        M[ix[a]][n] += y
        for b in ts:
            M[ix[a]][ix[b]] += 1
for i in range(n):
    M[i][i] += 1e-6
for c in range(n):  # Gauss-Jordan
    p = max(range(c, n), key=lambda r: abs(M[r][c]))
    M[c], M[p] = M[p], M[c]
    for r in range(n):
        if r != c:
            f = M[r][c] / M[c][c]
            M[r] = [a - f * b for a, b in zip(M[r], M[c])]
for t in sorted(teams, key=lambda t: -M[ix[t]][n] / M[ix[t]][ix[t]]):
    print(t[3:], round(M[ix[t]][n] / M[ix[t]][ix[t]], 2))
