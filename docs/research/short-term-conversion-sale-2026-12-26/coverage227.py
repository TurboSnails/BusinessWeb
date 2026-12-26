"""Coverage diagnostic. Hold the trading rule fixed and never use future terms for entry."""

from collections import Counter

import pandas as pd

from convert227 import (
    DAYS,
    DS,
    HERE,
    IX,
    eligible,
    load,
    m,
    process,
    read,
    select,
    write,
)


def implied(c, bond, parity):
    # Whole fen solutions in [(ratio - 0.5)*S/B, (ratio + 0.5)*S/B].
    s = round(c * 100)
    b = m.mill(bond)
    ratio = round(10000 * bond / parity)
    lo = ((2 * ratio - 1) * 5 * s + b - 1) // b
    hi = (2 * ratio + 1) * 5 * s // b
    return lo if lo == hi and lo > 0 else None


def main():
    dates, info, q, em, stk, cp = load()
    audit = Counter()
    updated = {k: d.copy() for k, d in cp.items()}
    use = [DS[IX[DAYS[0]] - 1]] + DAYS
    for k, t in dates.items():
        a = stk[info[k]["stock"]]
        for d in use:
            if (
                d < t
                or d not in a
                or a[d].is_st
                or not eligible(k, IX[d] + 1, info, q, em)
            ):
                continue
            v = implied(a[d].close, *em[k][d])
            p = cp.get(k, {}).get(d)
            key = "known" if p else "missing"
            audit[key] += 1
            if v is None:
                continue
            audit[key + "_unique"] += 1
            if p:
                audit["same"] += int(v == p)
                audit["off_gt_cent"] += int(abs(v - p) > 1)
            else:
                updated.setdefault(k, {})[d] = v
    rows = select(dates, info, q, em, stk, updated, prefix="extra_")
    old = {(r["code"], r["entry"]) for r in read(HERE / "orders.json.gz")}
    assert old <= {(r["code"], r["entry"]) for r in rows}
    events = [
        dict(process(r, q, stk, updated), added=(r["code"], r["entry"]) not in old)
        for r in rows
    ]
    df = pd.DataFrame(events)
    df.drop(columns="marks").to_csv(HERE / "extra_events.csv", index=False)
    print(audit)
    out = {"audit": dict(audit)}
    for name, z in (("added", df[df.added]), ("original", df[~df.added]), ("all", df)):
        out[name] = {}
        for key, x in z.groupby("rule"):
            g = x.groupby("entry")[["net", "double", "late", "bond", "fail"]].mean()
            out[name][key] = dict(
                n=len(x),
                days=len(g),
                converted=int(x.converted.sum()),
                bad=int(x.bad.sum()),
                **g.mean().to_dict(),
            )
    write(HERE / "coverage.json", out)
    print(out["all"])


if __name__ == "__main__":
    main()
