"""Distinguish an effective session from the actual calendar day printed on a notice."""

import pandas as pd
from exit343 import ledger, process, riskset, signals
from original343 import BOOKS, A, lib, read, save, write


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    ann = signals(m)
    pub = pd.read_csv(
        A / "events.csv.gz", usecols=["id", "date", "stamp"], dtype={"id": str}
    ).set_index("id")
    known = pub.date.to_dict()
    inv = read("inventory").query("mode == 'base'")
    orig = read("original").query("mode == 'base'")
    out = {}
    decisions = []
    curves = []
    for book in BOOKS:
        b = inv[inv.book == book]
        positions, _ = riskset(b, ann)
        path = orig[orig.book == book].reset_index(drop=True)
        for suffix, kind in [("P", "U"), ("M", "D")]:
            k = book + suffix
            out[k] = {}
            trials = {}
            for row in b.itertuples():
                eligible = [
                    ann[t, row.j]
                    for t in range(row.i, row.i + 9)
                    if (t, row.j) in ann and ann[t, row.j].kind == kind
                ]
                if eligible:
                    trials[row.Index] = (eligible, row)
            out[k]["before"] = sum(known[v[0].id] < r.buy for v, r in trials.values())
            out[k]["same"] = sum(known[v[0].id] == r.buy for v, r in trials.values())
            for name in ["marked", "after"]:
                count = 0
                lineup = []
                for items, r in trials.values():
                    filtered = [
                        a
                        for a in items
                        if known[a.id] > r.buy
                        or (name == "marked" and known[a.id] == r.buy)
                    ]
                    if filtered:
                        count += int(items[0].id != filtered[0].id)
                        lineup.append((filtered[0], r))
                if lineup:
                    rows, _ = process(m, positions, lineup, 1, 1)
                    meta, line = ledger(m, path, b, rows, 1)
                    meta.update(
                        rematched=count,
                        edge=rows.edge.sum(),
                        unpaired=int(rows.peers.eq(0).sum()),
                    )
                    decisions.append(
                        rows.assign(rule=k, mode=name, date=rows.id.map(known))
                    )
                    curves.append(line.assign(rule=k, mode=name))
                else:
                    meta = {
                        "hits": 0,
                        "gain": 0,
                        "rematched": 0,
                        "unpaired": 0,
                        "edge": None,
                    }
                out[k][name] = meta
            print(
                k,
                out[k]["before"],
                out[k]["same"],
                *[round(out[k][n]["gain"]) for n in ["marked", "after"]],
            )
    save("timing", pd.concat(decisions, ignore_index=True))
    save("timing_curves", pd.concat(curves, ignore_index=True))
    write("timing", out)


if __name__ == "__main__":
    main()
