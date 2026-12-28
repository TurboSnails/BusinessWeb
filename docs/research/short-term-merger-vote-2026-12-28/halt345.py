"""Post-hoc analysis conditional on the market-wide resumption calendar."""

import json

import numpy as np
import pandas as pd
from replica345 import read
from study345 import HERE, base, csv, lib


def summary(g):
    daily = g.groupby("day")[["net", "peerGross", "peerNet"]].mean()
    return {
        "events": len(g),
        "dates": len(daily),
        "means": daily.mean().to_dict(),
        "delta": (daily.net - daily.peerGross).mean(),
        "equal": (daily.net - daily.peerNet).mean(),
        "years": daily.groupby(daily.index.str[:4]).mean().to_dict("index"),
    }


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    v, _ = base.raw_tape(m)
    z = read("selection")
    e = read("events")
    a = e[e.A].dropna(subset=base.REFS)
    resumed = a[a.halt > 0]
    dates = {k: g for k, g in resumed.groupby("t")}
    rows = []
    previous = np.full(len(m.codes), -1, dtype=int)
    for t in range(resumed.t.max() + 1):
        live = np.isfinite(v[t])
        if t in dates:
            peers = np.flatnonzero(
                m.pool[t] & live & (previous >= 0) & (previous < t - 1)
            )
            peers = peers[~np.isin(peers, z.loc[z.t == t, "j"])]
            lag = t - previous[peers] - 1
            move = m.c[t, peers] / m.c[previous[peers], peers] - 1
            gross, net, _, status = m.legs(t, peers, t + 11)
            assert not (status == 3).any()
            for q in dates[t].itertuples():
                assert previous[q.j] == t - q.halt - 1 and m.days[t] == pd.Timestamp(
                    q.day
                )
                for name, ok in [
                    ("all", np.ones(len(peers), bool)),
                    (
                        "near",
                        (abs(lag - q.halt) <= 2) & (abs(move - q.ret) <= 0.03 + 1e-10),
                    ),
                ]:
                    for idx in np.flatnonzero(ok):
                        rows.append(
                            {
                                "group": name,
                                "id": q.id,
                                "day": q.day,
                                "code": q.code,
                                "peer": m.codes[peers[idx]],
                                "halt": q.halt,
                                "peerHalt": lag[idx],
                                "ret": q.ret,
                                "peerRet": move[idx],
                                "net": q.net,
                                "peerGross": gross[idx],
                                "peerNet": net[idx],
                            }
                        )
        previous[live] = t
    df = pd.DataFrame(rows)
    csv(df, "resumptions")
    g = (
        df.groupby(["group", "day", "id"])[["net", "peerGross", "peerNet"]]
        .mean()
        .reset_index()
    )
    stats = {k: summary(y) for k, y in g.groupby("group")}
    d = a.groupby("day").net.mean()
    by = d.groupby(d.index.str[:4]).mean()
    strict = a.merge(
        read("limits")[["id", "upper", "lower"]], on="id", validate="one_to_one"
    )
    clean = strict[~strict.upper & ~strict.lower]
    stats.update(
        resumed=len(resumed),
        resumedDates=resumed.day.nunique(),
        worst=by.idxmin(),
        best=by.idxmax(),
        removeWorst=d[d.index.str[:4] != by.idxmin()].mean(),
        removeBest=d[d.index.str[:4] != by.idxmax()].mean(),
        withoutLimits=clean.groupby("day").net.mean().mean(),
        cleanCount=len(clean),
    )
    (HERE / "halt.json").write_text(json.dumps(stats, allow_nan=False, indent=2) + "\n")
    for k in ("all", "near"):
        del stats[k]["years"]
    print(stats)


if __name__ == "__main__":
    main()
