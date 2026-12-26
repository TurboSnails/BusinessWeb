"""Event-only randomized order replay. Each row of the output is paired across A/B/C."""

import random
from collections import defaultdict

import pandas as pd

from reserve226 import ACCOUNT, prepare, rate_data, save, source, table


def blocks(groups):
    out = []
    dates = sorted(groups)
    for i in dates:
        group = defaultdict(list)
        for r in groups[i]:
            k = r["code"]
            group[k].append(
                (
                    k,
                    r["reason"] == "ok",
                    r.get("ceiling"),
                    r.get("paid"),
                    r.get("j"),
                    r.get("returned"),
                )
            )
        out.append((i, list(group.values())))
    return out


def run(batches, policy):
    # Sell proceeds available on the next entry date strictly after exit.
    from heapq import heappop, heappush

    cash = 1e6
    exits = []
    busy = {}
    for i, batch in batches:
        while exits and exits[0][0] < i:
            cash += heappop(exits)[1]
        free = cash
        for block in batch:
            if busy.get(block[0][0], -1) >= i:
                continue
            for k, ok, limit, paid, j, returned in block:
                if not ok and policy != "A":
                    continue
                need = limit if policy == "C" else 1e5
                if free < need:
                    continue
                free -= need
                if paid is not None:
                    cash -= paid
                    busy[k] = j
                    heappush(exits, (j, returned))
                break
    return cash + sum(u for _, u in exits) - 1e6


def main():
    rng = random.Random(226)
    ds = [d for d in rate_data()[0] if d >= ACCOUNT]
    batches = blocks(prepare(ds, source(), 15))
    seq = [b for _, b in batches if len(b) > 1]
    ref = {k: run(batches, k) for k in "ABC"}
    raw = []
    for _ in range(9999):
        for b in seq:
            rng.shuffle(b)
        raw.append([run(batches, k) for k in "ABC"])
    df = pd.DataFrame(raw, columns=list("ABC")).round(6)
    out = {"multi": len(seq), "batches": len(batches)}
    for a, b in ("BA", "CB", "CA"):
        df[a + b] = df[a] - df[b]
        ref[a + b] = ref[a] - ref[b]
    for key in df.columns:
        v = df[key].round(5)
        target = round(ref[key], 5)
        out[key] = {
            "reference": target,
            "mean": v.mean(),
            "quantiles": v.quantile([0.025, 0.25, 0.5, 0.75, 0.975]).to_list(),
            "ge": int((v >= target).sum()),
            "positive": int((v > 0).sum()),
            "zero": int((v == 0).sum()),
        }
    table("paths.csv.gz", [df.round(6)])
    save("priority.json", out)
    print(out)


if __name__ == "__main__":
    main()
