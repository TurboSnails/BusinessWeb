"""Reconcile the final GC001 trading interval across three Sina bar frequencies."""

import gzip
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

import pandas as pd
import requests

from cash224 import REPO, ROOT, interest, load, save, table, ticks

PATH = ROOT / "intraday.json.gz"
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh204001&scale={}&ma=no&datalen=5000"
START = "2022-11-15"
STOP = "2026-11-25"


def fetch(cache):
    src = {}
    for n in (5, 30, 60):
        p = cache / f"h{n}"
        url = URL.format(n)
        if not p.is_file():
            r = requests.get(
                url, headers={"Referer": "https://finance.sina.com.cn/"}, timeout=25
            )
            r.raise_for_status()
            p.write_bytes(r.content)
        b = p.read_bytes()
        rows = [
            [r[k] for k in ["day", "open", "close", "high", "low", "volume"]]
            for r in json.loads(b)
            if START <= r["day"][:10] <= STOP and (n == 60 or r["day"][11:16] > "15:00")
        ]
        src[n] = {"rows": rows, "url": url, "sha": hashlib.sha256(b).hexdigest()}
    PATH.write_bytes(
        gzip.compress(json.dumps(src, separators=(",", ":")).encode(), mtime=0)
    )


def group(tape):
    out = defaultdict(dict)
    for stamp, *v in tape["rows"]:
        key, tag = stamp.split()
        o, c, h, l = map(ticks, v[:4])
        assert 0 <= l <= min(o, c) <= max(o, c) <= h and int(v[4]) > 0
        assert tag[:5] not in out[key]
        out[key][tag[:5]] = [o, c, h, l, int(v[4])]
    return out


def combine(block):
    r = list(block.values())
    return [
        r[0][0],
        r[-1][1],
        max(x[2] for x in r),
        min(x[3] for x in r),
        sum(x[4] for x in r),
    ]


def reconcile():
    tape = load(PATH)
    h, m, b = [group(tape[str(n)]) for n in (60, 30, 5)]
    rows = []
    for d, *v in load(REPO / "rates.json.gz")["em_H1"]["rows"]:
        if not START <= d <= STOP:
            continue
        assert list(h[d]) == ["10:30", "11:30", "14:00", "15:00", "16:00"]
        daily = combine(h[d])
        o, c, hi, lo = map(ticks, v[:4])
        last = h[d]["16:00"]
        row = {
            "day": d,
            "match": daily[0] == o and daily[2:4] == [hi, lo],
            "close": c,
            "first": last[0],
            "low": last[3],
            "last": last[1],
            "high": last[2],
            "volume": last[4],
        }
        for key, subset, expected in [
            ("m30", m, ["15:30"]),
            ("m5", b, [f"15:{i:02d}" for i in range(5, 31, 5)]),
        ]:
            if d in subset and list(subset[d]) == expected:
                z = combine(subset[d])
                row[key] = int(z[:4] == last[:4])
                row[key + "_vol"] = int(z[-1] == last[-1])
                if key == "m5":
                    row["later"] = subset[d]["15:10"][0]
        rows.append(row)
    return pd.DataFrame(rows)


def main():
    f = reconcile()
    stats = {
        "days": len(f),
        "match": f.match.sum(),
        "issues": f[~f.match].day.tolist(),
        "range_misses": ((f.close < f.low) | (f.close > f.high)).sum(),
    }
    for k in ["m30", "m5", "m30_vol", "m5_vol"]:
        stats[k] = [f[k].count(), f[k].sum()]
    g = f[f.match].set_index("day")
    acct = pd.read_csv(ROOT / "balances.csv.gz", float_precision="round_trip")
    for key, frame in acct.groupby("book"):
        x = g.join(frame.set_index("day")[["principal", "interest", "span"]])
        assert x.span.gt(0).all()

        def income(series, frame=x):
            return pd.Series(
                [
                    interest(int(r), int(s), int(n)) / 100
                    for r, s, n in zip(series, frame.span, frame.principal, strict=True)
                ],
                index=frame.index,
            )

        assert (income(x.close) == x.interest).all()
        sub = x.dropna(subset=["later"])
        stats[key] = {
            "orders": (x.principal > 0).sum(),
            "close": x.interest.sum(),
            "first": income(x["first"]).sum(),
            "low": income(x.low).sum(),
            "five": len(sub),
            "five_close": sub.interest.sum(),
            "five_first": income(sub["first"], sub).sum(),
            "five_later": income(sub.later, sub).sum(),
        }
    ledger = pd.read_csv(ROOT / "ledger.csv.gz")
    for k, z in ledger[ledger.scenario == "base"].groupby("rule"):
        event = g.join(z.set_index("day")[["buy", "span", "delta", "reference"]]).query(
            "buy>0"
        )
        cost = sum(
            interest(r, s) for r, s in zip(event["first"], event.span, strict=True)
        )
        stats[k] = {
            "n": len(event),
            "base": event.delta.sum() / 100,
            "first": (event.delta.sum() + event.reference.sum() - cost) / 100,
        }
    table("after.csv.gz", f)
    save("after.json", stats)
    print(stats)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        fetch(Path(sys.argv[1]))
    main()
