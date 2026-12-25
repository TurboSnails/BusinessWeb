"""Post-hoc accounting and attribution. These are not alternate selection rules."""

import numpy as np
import pandas as pd

from audit219 import events, pair, read
from leader219 import RULES, Market, csv, save


def book(x, m, booked):
    t = x.t.to_numpy()
    j = x.j.to_numpy()
    e = x.copy()
    e["adv"] = m.adv[t, j]
    e["buy"] = m.days[t + 1].strftime("%F")
    y = (
        e.sort_values(["t", "adv", "j"], ascending=[True, False, True])
        .groupby("t")
        .head(5)
    )
    b = pd.DataFrame(
        booked["trades"],
        columns=["code", "buy", "sell", "qty", "paid", "received", "delay"],
    )
    z = b.merge(
        y[["t", "code", "buy", "net", "status", "leader", "sector"]],
        on=["code", "buy"],
        validate="1:1",
    )
    assert len(z) == len(b) and (z.status != 1).all()
    z["profit"] = z.received - z.paid
    z["account_return"] = z.profit / z.paid
    prof = z.groupby("buy").profit.sum()
    assert abs(prof.sum() + 1e6 - booked["path"][-1][-1]) < 0.01
    by_date = x.groupby("t").net.agg(["size", "mean"])
    single = by_date[by_date["size"] == 1]
    multi = by_date[by_date["size"] > 1]
    return z, {
        "events": len(x),
        "daily": x.groupby("t").net.mean().mean(),
        "equal": x.net.mean(),
        "picks": len(y),
        "selected": y.net.mean(),
        "filled": len(b),
        "filled_mean": z.net.mean(),
        "paid_mean": z.account_return.mean(),
        "weighted": z.profit.sum() / z.paid.sum(),
        "turnover": z.paid.sum(),
        "gain": prof.sum(),
        "top10": prof.nlargest(10).sum(),
        "rest": prof.sum() - prof.nlargest(10).sum(),
        "single": single["mean"].mean(),
        "single_dates": len(single),
        "multi": multi["mean"].mean(),
        "multi_dates": len(multi),
        "years": prof.groupby(prof.index.str[:4]).sum().to_dict(),
    }


def path(x, m):
    z = pair(x)
    assert len(z) > 0
    out = {}
    for end in ["h", "b"]:
        j = z["j_" + end].to_numpy()
        t = z.t_h.to_numpy()
        assert (z.t_b == t).all()
        valid = (
            m.buy[t + 1, j]
            & (m.next_sell[t + 2, j] == t + 2)
            & np.isfinite(z["intraday_" + end])
        )
        z["valid_" + end] = valid
        z["overnight_" + end] = (m.o[t + 2, j] - m.c[t + 1, j]) / m.o[t + 1, j]
        g, n, _, status = m.legs(t, j, t + 2)
        assert ((status[valid]) == 0).all()
        z["gross1_" + end] = g
        z["net1_" + end] = n
    z = z[z.valid_h & z.valid_b].copy()
    for k in ["intraday", "overnight", "gross1", "net1"]:
        a = z.groupby("date")[[k + "_h", k + "_b"]].mean()
        out[k] = {
            "high": a[k + "_h"].mean(),
            "low": a[k + "_b"].mean(),
            "diff": (a[k + "_h"] - a[k + "_b"]).mean(),
        }
    assert (
        abs(out["intraday"]["diff"] + out["overnight"]["diff"] - out["gross1"]["diff"])
        < 1e-10
    )
    return z[
        [
            "date",
            "leader",
            "code_h",
            "code_b",
            "cohort",
            *[k + "_" + s for s in ["h", "b"] for k in out],
        ]
    ], dict(n=len(z), days=len(a), **out)


def signal(x):
    def group(y):
        d = y.groupby("date")[["net", "B_net"]].mean()
        delta = d.net - d.B_net
        return {
            "n": len(y),
            "days": len(d),
            "net": d.net.mean(),
            "opposite": d.B_net.mean(),
            "diff": delta.mean(),
            "trim": d.net.sort_values().iloc[:-10].mean(),
            "trim_diff": delta.sort_values().iloc[:-10].mean(),
            "pre": d.net[d.index.year < 2017].mean(),
            "post": d.net[d.index.year >= 2017].mean(),
            "yearly": d.net.groupby(d.index.year).mean().to_dict(),
        }

    z = x[x.full.eq(True)]
    return {"yes": group(z[z.P2.eq(True)]), "no": group(z[z.P2.eq(False)])}


def main():
    f = events().query("side==1")
    m = Market()
    assert m.days[-1] < pd.Timestamp("2023-11-01")
    orders, bridge, paths, profiles, signals = {}, {}, {}, {}, {}
    source = read("paths.json.gz")
    for k in RULES:
        x = f[f.rule == k]
        orders[k], bridge[k] = book(x, m, source[k])
        signals[k] = signal(x)
        print(
            k,
            {n: round(v, 6) for n, v in bridge[k].items() if n != "years"},
            flush=True,
        )
    for k in "LF":
        paths[k], profiles[k] = path(f[f.rule.str.startswith(k)], m)
        print(k, profiles[k], flush=True)
    csv("orders", pd.concat(orders, names=["rule", "ix"]).reset_index())
    csv("opening", pd.concat(paths.values()))
    save("reasons.json", {"book": bridge, "opening": profiles, "signals": signals})


if __name__ == "__main__":
    main()
