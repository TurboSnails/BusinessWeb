"""Independent trade archive snapshots around each requested minute."""

import hashlib
import json
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
from nav335 import prices
from ticks335 import CACHE, HERE, points


def read(r):
    path = CACHE / (r["key"] + ".zip")
    assert hashlib.sha256(path.read_bytes()).hexdigest() == r["sha256"]
    with zipfile.ZipFile(path) as z:
        head = not z.open(z.namelist()[0]).read(1).isdigit()
    d = pd.read_csv(path, header=None, skiprows=int(head), usecols=[0, 1, 2, 4])
    assert d[0].is_monotonic_increasing and d[0].is_unique
    ts = d[4].to_numpy()
    assert ts.min() >= pd.Timestamp(r["period"]).value // 10**6 and ts.max() < (
        pd.Timestamp(r["period"]).value // 10**6 + 86400000
    )
    out = {}
    for t in points()[r["coin"]]:
        if not t.startswith(r["period"]):
            continue
        end = pd.Timestamp(t).value // 10**6 + 60000
        elapsed = end - ts
        recent = d[elapsed > 0].sort_values([4, 0]).iloc[-1]
        count = {
            str(i): int(np.count_nonzero((elapsed <= i * 1000) & (elapsed > 0)))
            for i in (1, 5, 60)
        }
        out[t] = {
            "stalenessMs": int(end - recent[4]),
            "id": int(recent[0]),
            "price": float(recent[1]),
            "trades": count,
        }
    return r["coin"], r["kind"], out


def main():
    details = json.loads((HERE / "tick-sources.json").read_text())
    series = {c: prices(c) for c in points()}
    facts = {c: {t: {} for t in times} for c, times in points().items()}
    with ThreadPoolExecutor(2) as pool:
        for c, k, values in pool.map(read, details):
            for t, item in values.items():
                name = "spot" if k == "s" else "perp"
                q = series[c].loc[t]
                item["close"] = float(q[name + "_c"])
                item["zero"] = bool(q[name + "_zero"])
                item["aligned"] = abs(item["price"] - item["close"]) < 1e-8 and item[
                    "zero"
                ] == (item["trades"]["60"] == 0)
                facts[c][t][name] = item
                print(c, t, name, item["stalenessMs"], item["aligned"], flush=True)
    assert all(len(r) == 2 for v in facts.values() for r in v.values())
    (HERE / "tails.json").write_text(json.dumps(facts, indent=2) + "\n")


if __name__ == "__main__":
    main()
