"""Check existing orders against a second source. No signals or trades added."""

import hashlib
import subprocess
import sys
from pathlib import Path

import pandas as pd

from audit250 import read
from run250 import save
from trades250 import CODES


def main():
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/L250")
    cache.mkdir(parents=True, exist_ok=True)
    meta = read("../short-term-etf-dividend-2026-12-25/minute.json.gz")
    accounts = read("accounts.json.gz")
    data = read("audit.json.gz")
    out = {}
    for k, code in CODES.items():
        name = code + ".parquet"
        path = next(
            (
                d / name
                for d in [cache, Path("/tmp/min203"), Path("/tmp/etf213")]
                if (d / name).exists()
            ),
            cache / name,
        )
        if not path.exists():
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--max-time",
                    "90",
                    meta[code]["url"],
                    "-o",
                    str(path),
                ],
                check=True,
            )
        assert hashlib.sha256(path.read_bytes()).hexdigest() == meta[code]["sha"]
        q = pd.read_parquet(path)
        assert q.symbol.eq(code).all() and q.timestamp.is_unique
        bars = {r["d"]: r for r in data[k]["bars"]}
        x = {
            r.timestamp.strftime("%F %H:%M"): r
            for r in q[
                (q.timestamp.dt.hour * 60 + q.timestamp.dt.minute).isin([570, 900])
            ].itertuples()
        }
        orders = [
            t
            for rule, res in accounts.items()
            if rule.startswith(k)
            for t in res["base"]["orders"]
        ]
        assert len(orders) == len({t["start"] for t in orders})
        last = q.timestamp.max().strftime("%F")
        eligible = [t for t in orders if t["end"] <= last]
        missing = []
        diff = []
        ratios = []
        for t in eligible:
            a = x.get(t["start"] + " 09:30")
            b = x.get(t["end"] + " 15:00")
            if not a or not b or min(a.volume, b.volume) <= 0:
                missing.append(t["signal"])
                continue
            if (
                round(a.open, 3) != bars[t["start"]]["o"]
                or round(b.close, 3) != bars[t["end"]]["c"]
            ):
                diff.append([t["signal"], round(a.open, 3), round(b.close, 3)])
            ratios.append((t["qty"] / min(a.volume, b.volume), t["signal"]))
        out[k] = {
            "sha": meta[code]["sha"],
            "url": meta[code]["url"],
            "last": last,
            "filled": len(orders),
            "eligible": len(eligible),
            "missing": missing,
            "different": diff,
            "checked": len(ratios),
            "over_1pct": sum(x[0] > 0.01 for x in ratios),
            "max_share": max(ratios),
        }
        print(
            k,
            len(orders),
            len(eligible),
            len(missing),
            len(diff),
            out[k]["over_1pct"],
            max(ratios),
        )
    save("minute.json", out)


if __name__ == "__main__":
    main()
