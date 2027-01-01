"""Fetch Einstein matches, all Championship division matches, division teams and COPRs for 2023-2026."""
import json, os, sys, time, urllib.request
OUT = sys.argv[1]  # run from the repo root (reads TBAKEY from .env) or set ENV_FILE
env = {}
for l in open(os.environ.get('ENV_FILE', '.env')):
    if '=' in l:
        k, v = l.strip().split('=', 1); env[k] = v.strip().strip('"').strip("'")
def get(path):
    req = urllib.request.Request('https://www.thebluealliance.com/api/v3' + path, headers={'X-TBA-Auth-Key': env['TBAKEY'], 'User-Agent': 'strat-calc-analysis'})
    for i in range(3):
        try:
            return json.load(urllib.request.urlopen(req, timeout=60))
        except Exception as e:
            err = e; time.sleep(2)
    raise err
def save(name, obj):
    json.dump(obj, open(os.path.join(OUT, name), 'w'))
for year in (2023, 2024, 2025, 2026):
    evs = get(f'/events/{year}/simple')
    divs = [e['key'] for e in evs if e['event_type'] == 3]
    cmp = [e['key'] for e in evs if e['event_type'] == 4]
    print(year, 'divisions', divs, 'einstein', cmp)
    save(f'{year}_events.json', {'divisions': divs, 'einstein': cmp})
    for ev in divs + cmp:
        save(f'{ev}_matches.json', get(f'/event/{ev}/matches'))
        if ev in divs:
            save(f'{ev}_teams.json', get(f'/event/{ev}/teams/keys'))
            save(f'{ev}_coprs.json', get(f'/event/{ev}/coprs'))
            save(f'{ev}_oprs.json', get(f'/event/{ev}/oprs'))
