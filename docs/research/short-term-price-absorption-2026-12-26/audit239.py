"""Check linked controls, simulated trades, daily aggregation and prespecified splits."""

import gzip
import json

import numpy as np
import pandas as pd

from ordered239 import FEATS, HERE, RULES, WIDTH, save

ID = ["date", "rule", "code"]


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "peer": str},
        parse_dates=["date"],
        float_precision="round_trip",
    )


def get(name):
    return json.loads((HERE / (name + ".json")).read_text())


def thin(f):
    last = {}
    for r in f.sort_values("t").itertuples():
        if r.t >= last.get(r.code, -10) + 5:
            last[r.code] = r.t
            yield r.Index


def calc(f):
    matched = f.dropna(subset=["C_net"])
    delta = (matched.net - matched.C_net).groupby(matched.date).mean()
    return {
        "n": len(f),
        "days": f.date.nunique(),
        "net": f.groupby("date").net.mean().mean(),
        "matches": len(matched),
        "both": delta.mean() if len(matched) else None,
    }


def cases(f, p):
    assert not p.duplicated(ID + ["peer"]).any()
    assert (
        not p.rename(columns={"code": "target", "peer": "code"})
        .merge(f, on=ID)
        .shape[0]
    )
    paired = p.merge(
        f[ID + FEATS], on=ID, validate="many_to_one", suffixes=("_ctrl", "")
    )
    assert len(paired) == len(p)
    delta = paired[FEATS].to_numpy() - paired[[k + "_ctrl" for k in FEATS]].to_numpy()
    assert (np.abs(delta) / WIDTH <= 1 + 1e-8).all()
    d = pd.DataFrame(delta, columns=FEATS)
    d[ID] = paired[ID]
    dd = d.groupby(ID)[FEATS].mean()
    a = p.groupby(ID).agg(
        C=("gross", "mean"), C_net=("net", "mean"), peers=("peer", "size")
    )
    f = f.set_index(ID)
    assert a.index.sort_values().equals(f[f.peers > 0].index.sort_values())
    assert np.allclose(a, f.loc[a.index, a.columns], rtol=1e-12, atol=1e-14)
    assert f.peers.max() <= 3 and f.C.notna().equals(f.peers.gt(0))
    return dd


def main():
    f, p, days = map(read, ["events", "pairs", "daily"])
    r, acct = get("results"), get("accounts")
    paths = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))
    delta = cases(f, p)
    out = {}
    for k in RULES:
        x = f[f.rule == k]
        u = days[days.rule == k]
        assert x.groupby("date").size().equals(u[u.signal > 0].set_index("date").signal)
        assert np.isclose(calc(x)["net"], r[k]["net"])
        stats = {}
        for name in ("A", "B", "C", "C_net"):
            d = (x.net - x[name]).groupby(x.date).mean().dropna()
            assert len(d) == r[k]["tests"][name]["n_days"]
            assert np.isclose(d.mean(), r[k]["tests"][name]["mean"])
            stats[name] = {
                "wins": int((d > 0).sum()),
                "trimmed": d.sort_values().iloc[:-10].mean(),
            }
        z = delta.xs(k, level="rule")
        trades = paths[k]["trades"]
        nav = np.array([i[-1] for i in paths[k]["path"]])
        assert len(trades) == acct[k]["closed"] and abs(nav[-1] - acct[k]["nav"]) < 1e-6
        assert np.isclose(min(nav / np.maximum.accumulate(nav) - 1), acct[k]["maxdd"])
        if not acct[k]["open"]:
            assert abs(sum(i[5] - i[4] for i in trades) + 1e6 - nav[-1]) < 1e-6
        out[k] = {
            "price": u.price.sum(),
            "stocks": x.code.nunique(),
            "thin": calc(x.loc[list(thin(x))]),
            "explore": calc(x[x.split]),
            "validate": calc(x[~x.split]),
            "before": calc(x[x.date.dt.year < 2017]),
            "after": calc(x[x.date.dt.year >= 2017]),
            "matched_diff": z.groupby(level="date").mean().mean().to_dict(),
            "mean_abs": z.abs().groupby(level="date").mean().mean().to_dict(),
            "comparisons": stats,
            "delayed_exits": sum(i[-1] > 0 for i in trades),
        }
    save("audit.json", out)


if __name__ == "__main__":
    main()
