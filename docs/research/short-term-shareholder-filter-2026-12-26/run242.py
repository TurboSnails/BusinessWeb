"""Incremental tests versus the existing order books, including matched random skips."""

import gzip
import json
from itertools import combinations

import numpy as np
import pandas as pd

from book242 import account
from orders242 import GAP, HERE, RULES, UNLOCK, cal, lib, load


def save(file, data):
    if isinstance(data, pd.DataFrame):
        b = data.to_csv(index=False).encode()
    else:
        b = (
            json.dumps(data, indent=2, allow_nan=False, default=lambda x: x.item())
            + "\n"
        ).encode()
    (HERE / file).write_bytes(gzip.compress(b, mtime=0) if file.endswith(".gz") else b)


def quotes(m, z):
    x = cal.prices(m).set_index(["date", "code"])[["open", "ref_close"]]
    q = {}
    for d in (1, 2):
        i = z.t.to_numpy() + d
        j = z.j.to_numpy()
        k = pd.MultiIndex.from_arrays([m.days[i], m.codes[j]])
        q.update(zip(zip(i, j, strict=True), x.reindex(k).to_numpy(), strict=True))
    return q


def price(m, z, q):
    x = z.copy()
    assert (m.days[x.t] == x.day).all() and (m.codes[x.j] == x.code).all()
    assert (m.days[x.t + 1] == x.buy).all() and x.t.max() + 32 <= m.last
    for lag in (0, 1):
        t, j = x.t.to_numpy() + lag, x.j.to_numpy()
        _, net, stress, st = m.legs(t, j, t + 11)
        assert (st != 3).all()
        op, ref = np.array([q[i + 1, k] for i, k in zip(t, j, strict=True)]).T
        ceiling = np.floor(ref * 1.05 * 100) / 100
        valid = (st != 1) & (op <= ceiling)
        assert (
            np.isfinite(net + stress).all()
            and np.isfinite(op[st != 1] + ref[st != 1]).all()
        )
        if lag == 0:
            x["net"] = np.where(valid, net, 0)
            x["stress"] = np.where(valid, stress, 0)
            x["status"] = st
            x["tradable"] = valid
        else:
            x["late"] = np.where(valid, net, 0)
    x["delta"] = np.where(x.skip, -x.net, 0)
    x["filtered"] = x.net + x.delta
    return x


def placebo(x, seed, n=9999):
    # Match calendar year and eligibility; keep the full day's order count in weights.
    rng = np.random.default_rng(seed)
    weights = 1 / x.groupby("day").code.transform("size") / x.day.nunique()
    y = x.assign(gain=-x.net * weights, year=x.day.dt.year)
    values = np.zeros(n)
    for _, a in y[y.reason == "ok"].groupby("year"):
        count = int(a.skip.sum())
        if not count:
            continue
        v = a.gain.to_numpy()
        for i in range(0, n, 250):
            u = rng.random((min(n - i, 250), len(a)))
            ids = np.argpartition(u, count - 1, axis=1)[:, :count]
            values[i : i + len(ids)] += v[ids].sum(1)
    real = y.loc[y.skip, "gain"].sum()
    assert abs(real - x.groupby("day").delta.mean().mean()) < 1e-12
    return {
        "mean": values.mean(),
        "lo": np.quantile(values, 0.025),
        "hi": np.quantile(values, 0.975),
        "p": (1 + sum(values >= real - 1e-14)) / (n + 1),
    }, values


def compare(x, m, k):
    days = x.groupby("day")[["net", "filtered", "delta"]].mean()
    diff = days.delta
    r = lib.boot(diff, pd.Series(1.0, index=diff.index), m.days, 10)
    sim, array = placebo(x, 20261226 + RULES.index(k))
    sub = x[x.skip]
    known = x[x.reason == "ok"]

    def tail(a):
        return np.sort(a)[: int(np.ceil(len(a) * 0.05))].mean()

    checks = {
        "pre": diff[diff.index.year < 2021].mean(),
        "post": diff[diff.index.year >= 2021].mean(),
        "trim": diff.drop(diff.nlargest(10).index).mean(),
        "explore": x[x.split].groupby("day").delta.mean().mean(),
        "validate": x[~x.split].groupby("day").delta.mean().mean(),
    }
    r.update(
        orders=len(x),
        eligible=len(known),
        skipped=len(sub),
        days_skipped=sub.day.nunique(),
        effective_days=sub[sub.tradable].day.nunique(),
        old=days.net.mean(),
        new=days.filtered.mean(),
        old_tail=tail(x.net),
        new_tail=tail(x.filtered),
        loss_skip=(sub.net <= -0.1).mean(),
        loss_known_keep=(known.loc[~known.skip, "net"] <= -0.1).mean(),
        skip_net=sub.net.mean(),
        loss_before=(x.net <= -0.1).sum(),
        loss_after=(x.filtered <= -0.1).sum(),
        checks=checks,
        placebo=sim,
        p=max(r["p_boot"] if r["p_boot"] is not None else 1, sim["p"]),
        years=days.groupby(diff.index.year).mean().to_dict("index"),
    )
    return r, array


def attribution(original, filtered, skip):
    data = []
    for book in [original, filtered]:
        trades = {(d, c): r - p for d, c, b, s, q, p, r in book["trades"]}
        assert len(trades) == len(book["trades"])
        data.append(trades)
    a, b = data
    assert not skip.intersection(b)
    removed = [a[key] for key in sorted(a.keys() & skip)]
    common = sum(b[key] - a[key] for key in sorted(a.keys() & b.keys()))
    other = sum(b[key] for key in sorted(b.keys() - a.keys())) - sum(
        a[key] for key in sorted(a.keys() - b.keys() - skip)
    )
    assert (
        abs(sum(b.values()) - sum(a.values()) - (-sum(removed) + common + other)) < 1e-6
    )
    return {
        "blocked": len(removed),
        "positive": sum(i > 0 for i in removed),
        "missed": sum(max(i, 0) for i in removed),
        "saved": -sum(min(i, 0) for i in removed),
        "best": max(removed),
        "worst": min(removed),
        "direct": -sum(removed),
        "common": common,
        "other": other,
        "new_fills": len(b.keys() - a.keys()),
        "lost_fills": len(a.keys() - b.keys() - skip),
    }


def replay(x, m, q, k, trades, paths):
    accounts = {}
    skipped = {(r.day.strftime("%F"), r.code) for r in x.itertuples() if r.skip}
    for mode, lag, slip in [("base", 0, 1), ("late", 1, 1), ("stress", 0, 2)]:
        rec = []
        a = {}
        for flag, name in [(False, "original"), (True, "filtered")]:
            stats, p = account(m, x, q, lag, slip, flag)
            a[name] = stats
            rec.append(p)
            assert stats["open"] == 0
            trades.append(
                pd.DataFrame(
                    p["trades"],
                    columns=["day", "code", "buy", "sold", "qty", "paid", "received"],
                ).assign(book=k, mode=mode, case=name)
            )
            paths.append(
                pd.DataFrame(
                    p["path"], columns=["date", "cash", "exposure", "nav"]
                ).assign(book=k, mode=mode, case=name)
            )
        if mode == "base":
            if k in "GE":
                label = "main" if k == "G" else "old_dated"
                ref = json.loads((GAP / "results.json").read_text())["accounts"][label]
                archive = json.loads(
                    gzip.decompress((GAP / "accounts.json.gz").read_bytes())
                )[label]
                assert (
                    rec[0]["trades"] == archive["trades"]
                    and rec[0]["path"] == archive["path"]
                )
            else:
                ref = json.loads((UNLOCK / "results.json").read_text())["results"][
                    "U2"
                ]["account"]
            assert (
                a["original"]["counts"] == ref["counts"]
                and abs(a["original"]["end"] - ref.get("nav", ref.get("end"))) < 1e-6
            )
        a["attribution"] = attribution(*rec, skipped)
        a["gain"] = a["filtered"]["end"] - a["original"]["end"]
        a["dd_diff"] = a["filtered"]["dd"] - a["original"]["dd"]
        accounts[mode] = a
    return accounts


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    z = load()
    q = quotes(m, z)
    a = price(m, z, q)
    save("priced.csv.gz", a)
    out, paths, fills, sims = {}, [], [], {}
    for k in RULES:
        x = a[a.book == k]
        r, sims[k] = compare(x, m, k)
        r["accounts"] = replay(x, m, q, k, fills, paths)
        out[k] = r
        print(k, r["mean"], r["accounts"]["base"]["gain"], flush=True)
    for k, p in lib.holm({k: r["p"] for k, r in out.items()}).items():
        r = out[k]
        r.update(
            holm=p,
            watch=bool(
                r["n_days"] >= 100
                and r["effective_days"] >= 50
                and r["mean"] >= 0.001
                and (r["t_hac"] or 0) >= 3
                and min(r["checks"].values()) > 0
                and p <= 0.05
                and r["new_tail"] > r["old_tail"]
                and all(
                    h["gain"] > 0 and h["dd_diff"] >= 0 for h in r["accounts"].values()
                )
            ),
        )
    overlap = {}
    for c, d in combinations(RULES, 2):
        same = a[a.book == c].merge(a[a.book == d], on=["code", "day"])
        assert (same.skip_x == same.skip_y).all()
        overlap[c + d] = {"same": len(same), "blocked": same.skip_x.sum()}
    save("results.json", {"books": out, "overlap": overlap})
    for file, df in [
        ("paths", pd.concat(paths)),
        ("fills", pd.concat(fills)),
        ("placebo", pd.DataFrame(sims)),
    ]:
        save(file + ".csv.gz", df)


if __name__ == "__main__":
    main()
