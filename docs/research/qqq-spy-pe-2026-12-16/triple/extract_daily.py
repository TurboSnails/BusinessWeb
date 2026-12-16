"""Extract SPY daily date, close, adjclose from ../SPY.json into daily.csv (stdlib only)."""
import csv, json, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
src = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / 'SPY.json'
res = json.loads(src.read_text())['chart']['result'][0]
assert res['meta']['symbol'] == 'SPY' and res['meta']['dataGranularity'] == '1d'
ts = res['timestamp']
close = res['indicators']['quote'][0]['close']
adj = res['indicators']['adjclose'][0]['adjclose']
assert len(ts) == len(close) == len(adj)
ny = timezone(timedelta(hours=-5))  # regular-session timestamps (13:30/14:30 UTC) fall on the same NY date
rows = []
for t, c, a in zip(ts, close, adj):
    if c is None or a is None:
        continue
    rows.append((datetime.fromtimestamp(t, ny).date().isoformat(), c, a))
dates = [r[0] for r in rows]
assert dates == sorted(set(dates)), 'dates must be unique and ascending'
with open(HERE / 'daily.csv', 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(['date', 'close', 'adjclose'])
    w.writerows((d, repr(c), repr(a)) for d, c, a in rows)
print(f'{len(rows)} rows {dates[0]} .. {dates[-1]}, dropped {len(ts) - len(rows)}')
