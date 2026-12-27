"""Cross-check the tail and fixed-stride sample against Tencent."""

import sys
import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from limit282 import HERE, m, write

sys.path.insert(0, str(HERE.parent / "short-term-cb-auction-2026-12-25"))
import vendor211 as provider


def sample():
    f = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    x = f[(f.leg == "C") & (f.status == "filled")].sort_values(["day", "code"])
    return pd.concat(
        [
            x.nsmallest(10, "net"),
            x.nlargest(10, "net"),
            *[s.iloc[::100] for _, s in x.groupby("group")],
        ]
    ).drop_duplicates(["day", "code"])


def run():
    x = sample()
    if "--fetch" in sys.argv:
        provider.CACHE.mkdir(parents=True, exist_ok=True)
        jobs = {}
        with ThreadPoolExecutor(3) as pool:
            for k, s in x.groupby("code"):
                assert s.day.max() < "2023-11"
                jobs[k] = pool.submit(provider.get, k, set(s.day))
                time.sleep(0.35)
            write(HERE / "vendor.json.gz", {k: j.result() for k, j in jobs.items()})
    raw = m.read(HERE / "vendor.json.gz")
    table = {
        (k, d): tuple(map(float, z))
        for k, items in raw.items()
        for part in items
        for d, *z in part["rows"]
    }
    rows = []
    for t in x.itertuples():
        line = {
            "day": t.day,
            "code": t.code,
            "venue": t.code[:2],
            "buy": t.buy,
            "sell": t.sell,
            "vol": t.buyvol,
        }
        if (t.code, t.day) in table:
            op, close, _, _, v = table[t.code, t.day]
            line.update(
                other_open=op,
                other_close=close,
                other_vol=v,
                open_err=op - t.buy,
                close_err=close - t.sell,
                volume_ratio=v * 10 / t.buyvol,
            )
        rows.append(line)
    df = pd.DataFrame(rows)
    print(
        len(df),
        df.groupby("venue")[["open_err", "close_err", "volume_ratio"]].agg(
            ["min", "max", "count"]
        ),
    )
    df.to_csv(HERE / "cross.csv", index=False)


if __name__ == "__main__":
    run()
