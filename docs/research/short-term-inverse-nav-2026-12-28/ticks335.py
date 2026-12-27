"""Use trade timestamps to diagnose stale or asynchronous end-of-minute prices."""

import json
import zipfile
from concurrent.futures import ThreadPoolExecutor

from fetch335 import CACHE, HERE, ROOT, fetch


def points():
    z = json.loads((HERE / "results.json").read_text())
    return {
        c: sorted(
            {
                v[k][a]["draws"][m][p]["time"]
                for k in v
                for a in ("all", "late")
                for m in ("mark", "active", "sale")
                for p in ("peak", "trough")
            }
        )
        for c, v in z.items()
    }


def get(t):
    c, k, d = t
    market, sym = ("spot", c + "USDT") if k == "s" else ("futures/cm", c + "USD_PERP")
    return fetch(
        {
            "coin": c,
            "kind": k,
            "period": d,
            "url": f"{ROOT}{market}/daily/trades/{sym}/{sym}-trades-{d}.zip",
        }
    )


def collect():
    items = sorted(
        {(c, k, t[:10]) for c, lst in points().items() for t in lst for k in ["s", "p"]}
    )
    with ThreadPoolExecutor(4) as pool:
        docs = list(pool.map(get, items))
    (HERE / "tick-sources.json").write_text(json.dumps(docs, indent=2) + "\n")
    for r in docs:
        with zipfile.ZipFile(CACHE / (r["key"] + ".zip")) as z:
            print(r["key"], z.open(z.namelist()[0]).readline()[:100])


if __name__ == "__main__":
    collect()
