"""Ex post attribution only. Do not call from the main backtest."""

import numpy as np
import pandas as pd

from run233 import HERE, REFS, RULES, account, base, first_only, lib, save, write


def overall(z):
    a = z.groupby("buy")[["net", *REFS]].mean().sort_values("net", ascending=False)
    return {
        "n": len(z),
        "dates": len(a),
        "median": a.net.median(),
        "trim": [a.iloc[i:].mean().to_dict() for i in range(11)],
    }


def main():
    e = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "id": str},
        float_precision="round_trip",
        parse_dates=["buy"],
    )
    f = pd.read_csv(HERE / "selection.csv.gz")
    m = lib.Market()
    assert m.days[-1] < lib.CUT <= pd.Timestamp("2023-11-01")
    ref, op = lib.matrix(m)
    out = {}
    for key in RULES:
        z = e[e[key]]
        ex = z[z.code != "002575"]
        out[key] = {
            "all": overall(z),
            "first": overall(first_only(z)),
            "exclude": overall(ex),
            "books": [account(m, ex, ref, op, delay)[-1] for delay in [0, 1]],
        }
        print(key, len(z), len(ex), out[key]["books"][0]["net_profit"])
    del ref, op
    v, s = base.raw_tape(m)
    rows = []
    for r in e[e.V].itertuples():
        t = r.t
        ids = np.flatnonzero(
            m.pool[t]
            & np.isfinite(v[t])
            & np.isfinite(v[t - 1])
            & (m.c[t - 1] > 0)
            & (m.group[t] == m.group[t, r.j])
        )
        hit = base.pattern(m, v, s, t, ids)[1]
        assert r.j in ids[hit]
        peers = ids[hit & ~np.isin(ids, f.loc[f.t == t, "j"])]
        gross, net, _, _ = m.legs(t, peers, t + 11)
        rows.append(
            {
                "id": r.id,
                "buy": r.buy,
                "net": r.net,
                "n": len(peers),
                "control": gross.mean() if len(peers) >= 5 else None,
                "paid": net.mean() if len(peers) >= 5 else None,
            }
        )
    p = pd.DataFrame(rows)
    save("peers.csv.gz", p)
    z = p.dropna().groupby("buy")[["net", "control", "paid"]].mean()
    out["same"] = {
        "days": len(z),
        **z.mean().to_dict(),
        "diff": (z.net - z.control).mean(),
        "both": (z.net - z.paid).mean(),
    }
    print(out["same"])
    write("audit.json", out)
    a = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "close",
            "volume",
            "ref_close",
            "is_suspended",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2018-10-25")),
            ("date", "<", pd.Timestamp("2018-11-15")),
            ("code", "==", "002575"),
        ],
    )
    a.sort_values("date").to_csv(HERE / "case.csv", index=False)
    print(a.to_string(index=False))


if __name__ == "__main__":
    main()
