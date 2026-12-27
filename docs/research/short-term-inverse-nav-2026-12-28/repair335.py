"""Rebuild all minutes on suspect dates from individual trades; keep deltas."""

import json
from concurrent.futures import ThreadPoolExecutor

from nav335 import prices
from ticks335 import HERE, get


def tasks():
    tasks = {
        (r["coin"], r["kind"], r["period"])
        for r in json.loads((HERE / "tick-sources.json").read_text())
    }
    for c in ["BTC", "ETH"]:
        d = prices(c)
        for k in ("spot", "perp"):
            bad = d[(d[k + "_zero"] == 1) | d[k + "_c"].isna()]
            tasks.update((c, k[0], str(t)) for t in bad.index.date)
    extra = HERE / "extra.json"
    if extra.exists():
        tasks.update(tuple(v) for v in json.loads(extra.read_text()))
    return sorted(tasks)


def main():
    keys = tasks()
    print("markets", len(keys), flush=True)
    with ThreadPoolExecutor(5) as pool:
        docs = []
        for i, r in enumerate(pool.map(get, keys)):
            docs.append(r)
            if i % 10 == 0:
                print(i, flush=True)
    (HERE / "full-sources.json").write_text(json.dumps(docs, indent=2) + "\n")


if __name__ == "__main__":
    main()
