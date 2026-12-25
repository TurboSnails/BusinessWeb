"""Event timing attribution. Correlations and next-day differences are descriptive."""

import gzip
import json

import pandas as pd

from leader219 import HERE, RULES, save

# isort: split
from scan import boot


def read(name):
    raw = (HERE / name).read_bytes()
    return json.loads(gzip.decompress(raw) if name.endswith(".gz") else raw)


def events():
    return pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "partner": str, "leader": str},
        parse_dates=["date"],
        float_precision="round_trip",
    )


def pair(f):
    ids = ["date", "sector", "leader", "side", "cohort"]
    z = f.assign(cohort=f.rule.str[0])
    g = z[z.rule.str.endswith("H")].merge(
        z[z.rule.str.endswith("B")], on=ids, suffixes=("_h", "_b"), validate="1:1"
    )
    assert (
        len(g) * 2 == len(z)
        and (g.partner_h == g.code_b).all()
        and (g.partner_b == g.code_h).all()
    )
    return g


def compare(x, cal, hold):
    g = pair(x)
    complete = g.dropna(
        subset=["gap_h", "gap_b", "intraday_h", "intraday_b", "nextday_h", "nextday_b"]
    )
    r = {"pairs": len(g), "complete": len(complete)}
    for k in ["score", "ret", "logcap", "gap", "intraday", "nextday"] + (
        ["gross", "net"] if hold else []
    ):
        source = complete if k in ["gap", "intraday", "nextday"] else g
        z = source.groupby("date")[[k + "_h", k + "_b"]].mean()
        diff = z[k + "_h"] - z[k + "_b"]
        t = boot(
            diff, pd.Series(1.0, index=z.index), cal, 5 if k in ["gross", "net"] else 1
        )
        t.pop("p_boot", None)
        r[k] = dict(
            high=z[k + "_h"].mean(),
            low=z[k + "_b"].mean(),
            pre=diff[diff.index.year < 2017].mean(),
            post=diff[diff.index.year >= 2017].mean(),
            **t,
        )
    return r


def summarize(x, cal):
    d = x.groupby("date")[["net", "gross", "sector_net", "sector_gross"]].mean()
    diff = d.net - d.sector_net
    out = boot(diff, pd.Series(1.0, index=d.index), cal, 5)
    out.pop("p_boot", None)
    out.update(**d.mean().to_dict())
    for name, b in [
        ("yes", x.P2.eq(True)),
        ("no", x.P2.eq(False)),
        ("explore", x.split.eq(True)),
        ("validate", x.split.eq(False)),
    ]:
        u = x[b & x.full.eq(True)] if name in ["yes", "no"] else x[b]
        out[name] = {
            "n": len(u),
            "net": u.groupby("date").net.mean().mean(),
            "days": u.date.nunique(),
        }
    return out


def main():
    f = events()
    cal = pd.DatetimeIndex([p[0] for p in read("paths.json.gz")["LH"]["path"]])
    pairs = {}
    for side in [1, -1]:
        for c in ["L", "F"]:
            k = ("up" if side == 1 else "down") + c
            a = pairs[k] = compare(
                f[(f.side == side) & f.rule.str.startswith(c)], cal, side == 1
            )
            print(
                k,
                a["pairs"],
                a["complete"],
                [
                    (n, round(v["mean"] * 100, 4), round(v["t_hac"], 2))
                    for n, v in a.items()
                    if isinstance(v, dict)
                ],
            )
    parts = {k: summarize(f[(f.side == 1) & (f.rule == k)], cal) for k in RULES}
    save("audit.json", {"pairs": pairs, "groups": parts})


if __name__ == "__main__":
    main()
