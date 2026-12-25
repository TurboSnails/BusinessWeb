"""Build matched execution requests, then archive only entry and exit dates."""

import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
BOOK = ROOT / "short-term-cb-book-2026-12-25"
FILL = ROOT / "short-term-cb-fill-2026-12-25"
sys.path[:0] = [str(BOOK), str(FILL)]
from book210 import M, R, read
from fetch199 import CACHE, START, fetch, write

FROM = {60: "2023-09-18", 15: START[15], 5: START[5]}


def requests():
    x = pd.read_csv(BOOK / "orders.csv.gz", dtype={"code": str})
    x = x[
        (x.scenario == "base")
        & (x.book == "MR")
        & (x.entry >= FROM[60])
        & (x.status == "exit")
    ]
    assert x.leg.value_counts().to_dict() == {"R": 279, "M": 136}
    z = pd.read_csv(R / "timing.csv", dtype=str).set_index("id")
    ms = read(M / "orders.json.gz")["M1P"]
    rs = {r["id"]: r for r in read(R / "orders.json.gz") if r["rule"] == "R5"}
    out = {}
    for t in x.itertuples():
        if t.leg == "R":
            v = rs[t.uid[1:]]
            names, quotes = v["B"], v["primary"]
            times = z.loc[t.uid[1:]]
            assert times.code == t.code and times.entry == t.entry
            timing = times.timing
        else:
            v = ms[t.uid[1:11]]
            names, quotes = v["matches"][t.code], v["trades"]
            timing = "calendar"
        assert len(set(names)) == (5 if t.leg == "R" else 3) and t.code not in names
        y = quotes[t.code]
        assert (t.entry, t.end, t.cap, t.buy, t.sell) == (
            y["entry"],
            y["end"],
            y["cap"],
            y["buy"],
            y["sell"],
        )
        out[t.uid] = (t, timing, {k: quotes[k] for k in [t.code, *names]})
    return out


def jobs():
    req = defaultdict(set)
    for t, _, names in requests().values():
        for k, r in names.items():
            assert t.entry == r["entry"]
            if "buy" not in r:
                continue
            for scale, start in FROM.items():
                if t.entry >= start and (scale == 60 or k == t.code):
                    req[scale, k].update([r["entry"], r["end"]])
    return [(m, k, sorted(ds)) for (m, k), ds in req.items()]


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    work = jobs()
    print(len(work), "requests", flush=True)
    futures = {}
    with ThreadPoolExecutor(4) as pool:
        for i, (m, k, ds) in enumerate(work):
            if not list(CACHE.glob(f"??{k}_{m}.json")):
                time.sleep(0.38)
            futures[f"{m}-{k}"] = pool.submit(fetch, (m, k, ds))
            if i % 60 == 0:
                print(i, flush=True)
    bars = {k: v.result() for k, v in sorted(futures.items())}
    print("missing", sum("error" in v for v in bars.values()))
    write(HERE / "bars.json.gz", bars)


if __name__ == "__main__":
    main()
