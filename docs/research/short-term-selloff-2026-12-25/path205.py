"""Post-hoc P&L attribution at daily marks, without changing an execution."""

import pandas as pd

from data205 import HERE, RULES, daily, read, trade204, write
from stats205 import inputs


def parts(t, k, i, ds, px):
    if not t["lots"]:
        return [0.0] * 4
    close = px[k][ds[i]][1]
    j = i + 1
    while ds[j] not in px[k]:
        j += 1
    assert j <= t["sales"][0][0]
    open_px = px[k][ds[j]][0]
    units = t["lots"] * 10
    tail = close * units - t["buy"]
    gap = (open_px - close) * units + sum(v for ex, _, v in t["dist"] if ex <= j)
    sell = (
        sum(x[2] for x in t["sales"])
        - open_px * units
        + sum(v for ex, _, v in t["dist"] if ex > j)
    )
    fees = -t["fee"] - sum(x[3] for x in t["sales"])
    assert tail + gap + sell + fees == round(t["net"] * trade204.BUDGET)
    return [x / trade204.BUDGET for x in [tail, gap, sell, fees]]


def main():
    ds, px, _ = daily()
    orders = read(HERE / "orders.json.gz")
    samples, _ = inputs()
    out = {}
    for flag in RULES:
        selected = []
        others = []
        for d, r in samples[flag].iterrows():
            legs = orders[d]["early" if flag == "E" else "wait"]
            chunks = {k: parts(t, k, ds.index(d), ds, px) for k, t in legs.items()}
            selected.append(chunks.pop(r.asset))
            others.append(pd.DataFrame(chunks).mean(axis=1).tolist())

        def df(rows):
            return pd.DataFrame(rows, columns=["tail", "gap", "sale", "fees"])

        own, peer = df(selected), df(others)
        assert (
            abs((own - peer).sum(axis=1).mean() - samples[flag].excess.mean()) < 1e-12
        )
        out[flag] = {
            "net": own.mean().to_dict(),
            "same": ((own - peer).mean()).to_dict(),
        }
        print(
            flag,
            *[round(x * 1e4, 2) for row in out[flag].values() for x in row.values()],
        )
    write(HERE / "parts.json", out)


if __name__ == "__main__":
    main()
