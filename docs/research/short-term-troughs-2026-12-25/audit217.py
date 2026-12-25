"""Secondary analyses. Never use an observed breach for selection."""

import numpy as np
import pandas as pd

from trough217 import HERE, RULES, save

# isort: split
from scan import boot


def load():
    return pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "peers": str},
        parse_dates=["date"],
        float_precision="round_trip",
    )


def match(f):
    names = ["cp", "cb", "tc", "bounce", "logcap"]
    g = f.assign(
        logcap=np.log(f.cap), risk=np.where(f.breach < 0, np.nan, f.breach > 0)
    )
    links = g.peers.dropna().str.split("|").explode()
    p = g.set_index(["date", "code"]).loc[
        pd.MultiIndex.from_arrays([g.date.loc[links.index], links])
    ]
    p.index = links.index
    assert (p.rule.str[0].to_numpy() == g.rule.loc[links.index].str[0].to_numpy()).all()
    assert (p.rule.to_numpy() != g.rule.loc[links.index].to_numpy()).all()
    z = p[["gross", "net", "risk", *names]].groupby(level=0).mean()
    np.testing.assert_allclose(z.gross, g.C.loc[z.index])
    np.testing.assert_allclose(z.net, g.C_net.loc[z.index])
    z.loc[p.risk.isna().groupby(level=0).any(), "risk"] = np.nan
    g["peer_risk"] = z.risk
    for k in names:
        g["d_" + k] = g[k] - z[k]
    return g


def first(x):
    last = {}
    out = []
    for i, t, j in zip(x.index, x.t, x.j, strict=True):
        if t >= last.get(j, -10) + 5:
            last[j] = t
            out.append(i)
    return x.loc[out]


def by_day(x):
    if not len(x):
        return {"n": 0}
    valid = x[x.risk.notna()]
    d = valid.groupby("date").risk.mean()
    return {
        "n": len(x),
        "days": x.date.nunique(),
        "net": x.groupby("date").net.mean().mean(),
        "valid": len(valid),
        "days_valid": len(d),
        "risk": d.mean() if len(d) else None,
        "breach_count": int(valid.risk.sum()),
        "first_day_counts": [int((valid.breach == a).sum()) for a in range(1, 6)],
    }


def audit(x, cal):
    out = {
        k: by_day(s)
        for k, s in [
            ("all", x),
            ("first", first(x)),
            ("explore", x[x.split]),
            ("rest", x[~x.split]),
            ("up", x[x.up]),
            ("other", x[~x.up]),
            ("P2", x[x.P2]),
            ("no_P2", x[~x.P2]),
        ]
    }
    paired = x.dropna(subset=["risk", "peer_risk"])
    if len(paired):
        delta = (paired.risk - paired.peer_risk).groupby(paired.date).mean()
        out["breach_difference"] = dict(
            n=len(paired),
            own=paired.groupby("date").risk.mean().mean(),
            peer=paired.groupby("date").peer_risk.mean().mean(),
            **boot(delta, pd.Series(1.0, index=delta.index), cal, 5),
        )
    out["balance"] = (
        x.groupby("date")[[k for k in x if k.startswith("d_")]].mean().mean().to_dict()
    )
    out["tail"] = {"worst": x.net.min(), "best": x.net.max(), "median": x.net.median()}
    return out


def main():
    import gzip
    import json

    f = match(load())
    paths = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))
    cal = pd.DatetimeIndex([x[0] for x in paths["2Q"]["path"]])
    stats = {}
    for k in RULES:
        stats[k] = audit(f[f.rule == k], cal)
        a = stats[k]
        print(
            k,
            [
                (
                    name,
                    a[name]["n"],
                    round(a[name]["net"] * 100, 3),
                    round(a[name]["risk"] * 100, 2),
                )
                for name in (
                    "all",
                    "first",
                    "explore",
                    "rest",
                    "P2",
                    "no_P2",
                    "up",
                    "other",
                )
            ],
            a.get("breach_difference"),
            a["balance"],
        )
    save("audit.json", stats)


if __name__ == "__main__":
    main()
