"""Post-result risk checks only. Never use a future matched order to trade."""

import numpy as np
import pandas as pd

from orders242 import HERE, RULES, lib
from run242 import save


def risk(a):
    return {
        "n": len(a),
        "big_loss": (a <= -0.1).mean(),
        "big_win": (a >= 0.1).mean(),
        "size": a.abs().mean(),
        "net": a.mean(),
    }


def matches(x):
    days = x.day.to_numpy()
    codes = x.code.to_numpy()
    valid = x.ready.to_numpy()
    other = valid & ~x.skip.to_numpy()
    bank = x[["r20", "vol", "cap", "age_y"]].to_numpy() / [0.1, 0.01, 1, 1]
    rows = []
    for i in np.flatnonzero(valid & x.skip.to_numpy()):
        mask = (
            other
            & (codes != codes[i])
            & (np.abs(days - days[i]) <= np.timedelta64(90, "D"))
        )
        available = np.flatnonzero(mask)
        dist = ((bank[available] - bank[i]) ** 2).sum(axis=1)
        ids = available[np.lexsort((codes[available], days[available], dist))]
        # A company only contributes one peer per target.
        loc = np.sort(np.unique(codes[ids], return_index=True)[1])[:3]
        if len(loc) < 3:
            continue
        p = ids[loc]
        for h in p:
            rows.append(
                {
                    "id": int(i),
                    "peer": int(h),
                    "code": codes[i],
                    "day": days[i],
                    "control": codes[h],
                    "date": days[h],
                    "score": np.linalg.norm(bank[i] - bank[h]),
                }
            )
    return pd.DataFrame(rows)


def paired(x, cal):
    x = x[x.reason == "ok"].reset_index(drop=True)
    p = matches(x)
    a = x.loc[p.id].reset_index(drop=True)
    b = x.loc[p.peer].reset_index(drop=True)
    out = {
        "skipped": risk(x[x.skip].net),
        "kept": risk(x[~x.skip].net),
        "n": p.id.nunique(),
        "codes": p.code.nunique(),
        "peer_orders": p.peer.nunique(),
        "vol_skip": x.loc[x.skip, "vol"].mean(),
        "vol_keep": x.loc[~x.skip, "vol"].mean(),
    }
    for k in ("vol", "r20", "age_y", "cap", "big_loss", "big_win", "size", "net"):

        def metric(d, k=k):
            if k == "big_loss":
                return (d.net <= -0.10).astype(float)
            if k == "big_win":
                return (d.net >= 0.10).astype(float)
            if k == "size":
                return d.net.abs()
            return d[k]

        left, right = metric(a), metric(b)
        z = (left - right).groupby(p.day).agg(["sum", "size"])
        r = lib.boot(z["sum"], z["size"], cal, 10)
        mu = r["mean"]
        se = abs(mu / r["t_hac"]) if r["t_hac"] else None
        assert abs(mu - left.mean() + right.mean()) < 1e-10
        out[k] = {
            "skip": left.mean(),
            "control": right.mean(),
            "diff": mu,
            "lo": mu - 1.96 * se if se else None,
            "hi": mu + 1.96 * se if se else None,
        }
    return out, p


def random_tail(x, seed, history):
    rng = np.random.default_rng(seed)
    x = x.reset_index(drop=True)
    w = 1 / x.groupby("day").code.transform("size") / x.day.nunique()
    y = x.assign(year=x.day.dt.year)
    n = 9999
    blocked = np.zeros((n, len(y)), dtype=bool)
    for _, a in y[y.reason == "ok"].groupby("year"):
        count = int(a.skip.sum())
        if not count:
            continue
        for i in range(0, n, 250):
            u = rng.random((min(n - i, 250), len(a)))
            # Independent full sort, paired with the original simulation.
            ids = np.argsort(u, axis=1)[:, :count]
            blocked[i + np.arange(len(ids))[:, None], a.index.to_numpy()[ids]] = True
    delta = blocked @ (-x.net * w).to_numpy()
    assert np.allclose(history, delta, rtol=1e-12, atol=1e-14)
    count = int(np.ceil(len(x) * 0.05))
    left = np.sort(x.net)[:count].mean()
    actual = np.sort(x.filtered)[:count].mean() - left
    draw = np.where(blocked, 0, x.net.to_numpy())
    random = np.partition(draw, count - 1, axis=1)[:, :count].mean(1) - left
    return {
        "observed": actual,
        "mean": random.mean(),
        "lo": np.quantile(random, 0.025),
        "hi": np.quantile(random, 0.975),
        "upper": (1 + (random >= actual - 1e-14).sum()) / (1 + n),
    }


def scale(x):
    a = x[x.case == "original"]
    b = x[x.case == "filtered"]
    fraction = (b.exposure / b.nav).mean() / (a.exposure / a.nav).mean()
    nv = 1e6 * (1 + fraction * a.nav.pct_change().fillna(0)).cumprod()
    return {"scale": fraction, "end": nv.iloc[-1], "dd": (nv / nv.cummax() - 1).min()}


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    x = pd.read_csv(
        HERE / "priced.csv.gz",
        dtype={"code": str},
        parse_dates=["day"],
        float_precision="round_trip",
    )
    m = lib.Market()
    t = x.t.to_numpy()
    j = x.j.to_numpy()
    closes = m.c[t[:, None] + np.arange(-20, 1), j[:, None]]
    v = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "volume", "is_suspended"],
        filters=[("date", ">=", m.days[0]), ("date", "<", lib.CUT)],
    )
    live = np.zeros(m.c.shape, bool)
    i, k = m.days.get_indexer(v.date), m.codes.get_indexer(v.code)
    live[i, k] = (v.volume > 0) & ~v.is_suspended.fillna(True)
    x["ready"] = (closes > 0).all(1) & live[
        t[:, None] + np.arange(-20, 1), j[:, None]
    ].all(1)
    with np.errstate(invalid="ignore", divide="ignore"):
        x["r20"] = closes[:, -1] / closes[:, 0] - 1
        x["vol"] = np.std(closes[:, 1:] / closes[:, :-1] - 1, ddof=1, axis=1)
    x.loc[~x.ready, ["r20", "vol"]] = np.nan
    x["cap"] = np.log(m.cap[t, j])
    first = np.argmax(m.c > 0, axis=0)
    x["age_y"] = (m.days[t] - m.days[first[j]]).days / 365.25
    paths = pd.read_csv(HERE / "paths.csv.gz", float_precision="round_trip")
    sims = pd.read_csv(HERE / "placebo.csv.gz", float_precision="round_trip")
    out = {}
    pairs = []
    for k in RULES:
        g = x[x.book == k]
        r, p = paired(g, m.days)
        pairs.append(p.assign(book=k))
        r["random_tail"] = random_tail(g, 20261226 + RULES.index(k), sims[k])
        r["scaled"] = scale(paths[(paths.book == k) & (paths["mode"] == "base")])
        out[k] = r
    save("risk.json", out)
    save("pairs.csv.gz", pd.concat(pairs, ignore_index=True))


if __name__ == "__main__":
    main()
