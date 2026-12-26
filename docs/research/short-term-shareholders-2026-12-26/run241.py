"""Six prespecified long-only screens. Trade from the common decision date."""

import pandas as pd

from mechanism241 import diagnose
from panel241 import RULES, base, build, lib, read, save


def score(m, s, ref, op, k):
    r = base.evaluate(m, s)
    y = s.dropna(subset=lib.REFS)
    r.update(
        stress=y.groupby("day").stress.mean().mean(),
        opposite_or_flat=((s.growth >= 0) if k in "CPLW" else (s.growth <= 0)).mean(),
        growth=s.growth.median(),
    )
    if r["dates"] < 2:
        r.update(
            gross=y.gross.mean(),
            net=y.net.mean(),
            late=y.late_net.mean(),
            win=(y.loc[y.status != 1, "net"] > 0).mean(),
        )
    orders, curves = [], []
    for lag, field in enumerate(("account", "late_account")):
        fills, series, stats = lib.account(m, s, ref, op, delay=lag)
        cross = lib.simulate(m, s, ref, op, delay=lag)
        assert (
            abs(stats["nav"] - cross["nav"]) < 1e-6
            and stats["counts"] == cross["counts"]
        )
        r[field] = stats
        orders.append(fills.assign(rule=k, delay=lag))
        curves.append(series.reset_index(names="day").assign(rule=k, delay=lag))
    return r, orders, curves


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    v, sgn = base.raw_tape(m)
    x, audit = build(m, v, sgn)
    print(audit, flush=True)
    z = read("intervals")
    z["period"] = pd.to_datetime(z.period)
    diagnose(z)
    e = base.price(m, x, v, sgn)
    del v, sgn
    assert len(e) == len(x) and not e.duplicated(["code", "t"]).any()
    save("events.csv.gz", e)
    ref, op = lib.matrix(m)
    tests, orders, curves = {}, {}, []
    for k in RULES:
        s = e[e["sel_" + k]]
        r, f, c = score(m, s, ref, op, k)
        tests[k] = r
        orders[k] = pd.concat(f, ignore_index=True)
        curves.extend(c)
        print(k, r["n"], r["dates"], r["net"], r["p"], flush=True)
    for k, p in lib.holm({k: r["p"] for k, r in tests.items()}).items():
        r = tests[k]
        r.update(
            holm=p,
            watch=bool(
                r["screen"]
                and p <= 0.05
                and all(
                    r[h]["nav"] > 1e6 and r[h]["end_positions"] == 0
                    for h in ("account", "late_account")
                )
            ),
        )
    y = e.dropna(subset=lib.REFS)
    spread = y[y.sel_C].groupby("day").net.mean() - y[y.sel_F].groupby("day").net.mean()
    spread = spread.dropna()
    delta = (
        base.boot(spread, pd.Series(1.0, index=spread.index), m.days, lib.H)
        if len(spread)
        else {}
    )
    save("orders.csv.gz", pd.concat(orders.values(), ignore_index=True))
    save("curves.csv.gz", pd.concat(curves, ignore_index=True))
    save("results.json", {"audit": audit, "tests": tests, "spread": delta})


if __name__ == "__main__":
    main()
