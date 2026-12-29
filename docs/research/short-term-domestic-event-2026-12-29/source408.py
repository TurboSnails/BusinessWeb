"""L-408: build a compact matched quote snapshot using only pre-November 2023 data."""
import csv
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "research-py"))
from factorlab import store

ARCHIVE = HERE.with_name("short-term-allot-2026-12-25")
TERMS = HERE.with_name("short-term-cb-strike-2026-12-29") / "terms.csv"
CUTOFF = "2023-09-28"


def issues():
    with TERMS.open() as f:
        rows = list(csv.DictReader(f))
    with gzip.open(ARCHIVE / "issues.json.gz") as f:
        raw = {x["SECURITY_CODE"]: x for x in json.load(f)["rows"]
               if not x["SECURITY_CODE"].startswith("404")}
    assert set(raw) == {r["code"] for r in rows} and len(rows) == 765
    for r in rows:
        original = raw[r["code"]]
        assert r["stock"] == original["CONVERT_STOCK_CODE"]
        assert r["sub"] == original["PUBLIC_START_DATE"][:10]
        assert r["disclosed"] < r["sub"] and "2017-09-08" <= r["sub"] <= "2023-08-01"
        r["record"] = original["SECURITY_START_DATE"][:10]
    return sorted(rows, key=lambda x: (x["sub"], x["code"]))


def board(stock):
    for b, prefixes in enumerate([("60",), ("00",), ("300", "301"), ("688",)]):
        if stock.startswith(prefixes):
            return b
    return -1


def panel(year):
    # Rolling features have at least 20 prior sessions; allow 16 sessions for the final sale.
    start, end = f"{year-1}-11-01", min(CUTOFF, f"{year+1}-02-28")
    assert pd.Timestamp(end) < store.lockbox_start("cn")
    fields = ["open", "ref_close", "open_adj", "close_adj", "amount", "volume",
              "mcap_float", "is_st", "is_suspended", "limit_ratio"]
    data = store.read_prices("cn", columns=fields, start=start, end=end)
    assert data.date.max() <= pd.Timestamp(end) and not data.duplicated(["code", "date"]).any()
    i, dates = pd.factorize(data.date, sort=True)
    j, codes = pd.factorize(data.code, sort=True)
    dates = list(pd.DatetimeIndex(dates).strftime("%Y-%m-%d"))
    codes = list(codes)
    arr = {}
    for k in fields:
        a = np.full((len(dates), len(codes)), np.nan)
        a[i, j] = data[k].to_numpy(dtype=float, na_value=np.nan)
        arr[k] = a
    live = (arr["is_suspended"] == 0) & (arr["volume"] > 0) & (arr["amount"] > 0)
    arr["live"] = live
    turnover = np.where(live, arr["amount"], np.nan)
    arr["past"] = pd.DataFrame(turnover).rolling(20, min_periods=15).median().shift(1).to_numpy()
    return dates, codes, arr


def factors(a, d):
    good = (a["live"][d] & (a["is_st"][d] == 0) & (a["past"][d] >= 10_000_000)
            & (a["mcap_float"][d] > 0) & (a["close_adj"][d] > 0)
            & (a["close_adj"][d-1] > 0) & (a["close_adj"][d-20] > 0))
    with np.errstate(divide="ignore", invalid="ignore"):
        x = np.column_stack([a["mcap_float"][d], a["past"][d],
                             a["close_adj"][d] / a["close_adj"][d-1] - 1,
                             a["close_adj"][d] / a["close_adj"][d-20] - 1,
                             a["amount"][d] / a["past"][d]])
    return good, x


def neighbors(x, pool, target, exclude):
    ix = np.flatnonzero(pool)
    ranks = pd.DataFrame(x[ix]).rank(pct=True).to_numpy()
    distance = ((ranks - ranks[np.searchsorted(ix, target)]) ** 2).sum(axis=1)
    return [int(j) for j in ix[np.argsort(distance, kind="stable")] if j not in exclude][:5]


def quote(a, i, j):
    if not a["live"][i, j]:
        return None
    v = [a[k][i, j] for k in ("open", "ref_close", "open_adj", "close_adj", "limit_ratio")]
    if not np.isfinite(v).all() or min(v) <= 0:
        return None
    return v


def extract(year, rows):
    dates, codes, a = panel(year)
    index = {code: j for j, code in enumerate(codes)}
    boards = np.array([board(c) for c in codes])
    exclude = defaultdict(set)
    for row in rows:
        exclude[row["sub"]].add(index[row["stock"]])
    events = []
    for row in rows:
        s = dates.index(row["sub"])
        j = index[row["stock"]]
        assert dates[s-1] == row["record"] and s > 21 and boards[j] >= 0
        for rule, d, hold in [("E1", s-1, 1), ("E2", s, 5)]:
            event = {k: row[k] for k in ("sub", "code", "stock", "record", "disclosed")}
            event.update(rule=rule, buy=dates[d+1], paths=[])
            good, x = factors(a, d)
            if rule == "E2":
                good &= (x[:, 2] < 0) & (x[:, 4] > 1)
            if good[j]:
                peers = neighbors(x, good & (boards == boards[j]), j, exclude[row["sub"]])
                for h in [j, *peers]:
                    event["paths"].append(dict(
                        stock=codes[h], factors=x[h].tolist(),
                        quotes=[quote(a, u, h) for u in range(d + 1, d + hold + 12)]))
            events.append(event)
    return events, [d for d in dates if d.startswith(str(year)) and d >= "2017-09-08"]


if __name__ == "__main__":
    rows = issues()
    events, calendar = [], []
    for year in range(2017, 2024):
        batch, days = extract(year, [r for r in rows if r["sub"].startswith(str(year))])
        events.extend(batch)
        calendar.extend(days)
        print(year, len(batch), len(days), flush=True)
    assert len(events) == 1530 and calendar[-1] == CUTOFF
    payload = json.dumps(dict(calendar=calendar, events=events), allow_nan=False, separators=(",", ":"))
    (HERE / "inputs.json.gz").write_bytes(gzip.compress(payload.encode(), mtime=0))
