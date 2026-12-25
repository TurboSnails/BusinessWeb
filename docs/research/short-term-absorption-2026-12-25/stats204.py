"""Eight pre-specified contrasts with both benchmarks on the full session clock."""

import pandas as pd

from data204 import HERE, daily, hac, read, resample, write
from trade204 import NAMES


def load_events():
    return pd.read_csv(
        HERE / "events.csv.gz", dtype={"asset": str}, float_precision="round_trip"
    )


def compare(a, b, ds, paired):
    if paired:
        a = a.loc[a.index.intersection(b.index)]
        b = b.loc[a.index]
    else:
        assert not len(a.index.intersection(b.index))
    assert a.index.isin(ds).all() and b.index.isin(ds).all()
    p, ci = resample(a.net, b.gross, ds)
    x, y = a.net, b.gross

    def section(early):
        u = x[(x.index < "2021") == early]
        v = y[(y.index < "2021") == early]
        return float(u.mean() - v.mean()) if len(u) and len(v) else None

    return dict(
        n=len(x),
        controls=len(y),
        ctrl_mean=y.mean(),
        diff=x.mean() - y.mean(),
        same=x.mean() - b.net.mean(),
        gross=a.gross.mean() - y.mean(),
        p=p,
        ci=ci,
        t=hac(x, y, ds),
        early_n=[int((s.index < "2021").sum()) for s in (x, y)],
        early=section(True),
        later=section(False),
        trim=(x - y).nsmallest(len(x) - 10).mean()
        if paired
        else x.nsmallest(len(x) - 10).mean() - y.mean(),
        **{
            m: a[m + "_net"].mean() - b[m + "_gross"].mean()
            for m in ["double", "worst", "late"]
        },
    )


def eligible(r):
    return bool(
        r["n"] >= 80
        and r["avg"]["weight"] >= 0.90
        and r["clear"]
        and r["avg"]["net"] > 0
        and r["holm"] <= 0.05
        and r["account"]["after"] > 0
        and all(
            min(c["n"], c["controls"]) >= 60
            and c["t"] >= 3
            and c["diff"] >= 0.001
            and all(
                (c[k] or 0) > 0
                for k in ["early", "later", "trim", "double", "worst", "late"]
            )
            for c in (r["A"], r["B"])
        )
    )


def adjust(out):
    last = 0
    for j, r in enumerate(sorted(out.values(), key=lambda r: r["p"])):
        last = min(1, max(last, (len(out) - j) * r["p"]))
        r["holm"] = last
        r["watch"] = eligible(r)


def main():
    t = load_events()
    ds = daily()[0][:-5]
    accounts = read(HERE / "accounts.json.gz")
    out = {}
    assert not t.filter(regex="failed|split").any().any()
    for key in NAMES:
        k, flag = key[:-1], key[-1]
        own = t[t.asset.eq(k)].set_index("date")
        a = own[own.signal.eq(flag)]
        b = own[own.signal.eq("H" if flag == "L" else "L")]
        peers = t[~t.asset.eq(k)].groupby("date").mean(numeric_only=True)
        av = a.mean(numeric_only=True).to_dict()
        av.update(
            d_per_tick=(a.down_value / a.d_ticks).mean(),
            u_per_tick=(a.up_value / a.u_ticks).mean(),
        )
        r = {
            "n": len(a),
            "avg": av,
            "median": a.net.median(),
            "wins": (a.net > 0).mean(),
            "delayed": int(a.delayed.sum()),
            "no_fill": int(a.fill.eq(0).sum()),
            "clear": True,
            "account": accounts[key]["summary"],
            "A": compare(a, b, ds, False),
            "B": compare(a, peers, ds, True),
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        out[key] = r
    adjust(out)
    write(HERE / "results.json", out)
    for k, r in out.items():
        print(
            k,
            r["n"],
            *[round(r["avg"][x] * 1e4, 2) for x in ["gross", "net"]],
            *[round(r[x]["diff"] * 1e4, 2) for x in "AB"],
            r["holm"],
            r["watch"],
        )


if __name__ == "__main__":
    main()
