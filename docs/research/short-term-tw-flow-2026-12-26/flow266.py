"""L-266. All windows are on the market calendar. Returns are percentage points."""

import gzip
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
FLOW = ["F", "T", "D", "A"]
RULES = ["P", "B", "PB", "PN"]


def load(root=ROOT):
    frame = pd.read_csv(root / "panel.csv.gz")
    days = np.sort(frame.date.unique())
    codes = np.sort(frame.code.unique())
    panels = {
        col: frame.pivot(index="date", columns="code", values=col)
        .reindex(index=days, columns=codes)
        .to_numpy(float)
        for col in frame.columns[2:]
    }
    return days, codes, panels


def shape(o, c, v):
    up = c[1:] > o[1:]
    dn = c[1:] < o[1:]
    u = up.sum(0)
    d = dn.sum(0)
    enough = (u >= 3) & (d >= 3)
    hit = (
        enough
        & (3 * (up & (v[1:] > v[:-1])).sum(0) >= 2 * u)
        & (3 * (dn & (v[1:] < v[:-1])).sum(0) >= 2 * d)
    )
    return enough, hit & (10 * (up * v[1:]).sum(0) * d >= 13 * (dn * v[1:]).sum(0) * u)


def trades(a, t, index, lag):
    start = t + lag
    o = a["o"][:, index]
    prev = a["c"][:, index]
    base = a["base"][:, index]
    ref = a["ref"][:, index]
    pre = a["pre"][:, index]

    def ratio(j):
        basis = np.where(base[j] > 0, base[j], prev[j - 1])
        return o[j] / np.where(basis > 0, basis, np.nan)

    buy = (o[start] > 0) & (ratio(start) > 0) & (ratio(start) < 1.09 - 1e-10)
    end = np.full(len(index), -1)
    for j in range(start + 5, start + 8):
        ok = buy & (end < 0) & (o[j] > 0) & (ratio(j) > 0.91 + 1e-10)
        end[ok] = j
    factor = np.ones(len(index))
    for j in range(start + 1, start + 8):
        ok = (end >= j) & (ref[j] > 0)
        factor[ok] *= pre[j, ok] / ref[j, ok]
    mult = np.where(
        end >= 0,
        o[end, np.arange(len(index))] / np.where(buy, o[start], 1),
        np.where(buy, 0.0, 1.0),
    )

    def net(slip):
        return np.where(
            buy,
            100
            * (
                mult
                * factor
                * (1 - slip)
                * (1 - 0.001425 - 0.003)
                / ((1 + slip) * (1 + 0.001425))
                - 1
            ),
            0,
        )

    return {
        "raw": 100 * (mult - 1),
        "gross": 100 * (mult * factor - 1),
        "net": net(0.001),
        "stress": net(0.002),
        "skip": ~buy,
        "loss": buy & (end < 0),
        "wait": end > start + 5,
        "exit": end,
        "adjusted": factor != 1,
    }


def panel(days, codes, a):
    valid = (
        (a["vol"] > 0)
        & (a["amt"] > 0)
        & (a["l"] > 0)
        & (a["l"] <= np.minimum(a["o"], a["c"]))
        & (a["h"] >= np.maximum(a["o"], a["c"]))
    )
    frames = []
    for t in range(10, len(days) - 9):
        w = slice(t - 10, t + 1)
        ten = slice(t - 9, t + 1)
        enough, hit = shape(a["o"][w], a["c"][w], a["vol"][w])
        c = a["c"][w]
        daily = c[1:] / np.where(c[:-1] > 0, c[:-1], np.nan) - 1
        amt = np.median(a["amt"][ten], axis=0)
        mask = (
            enough
            & valid[w].all(0)
            & (a["pre"][ten] == 0).all(0)
            & (abs(daily) <= 0.101 + 1e-12).all(0)
            & (amt >= 5e7)
            & (c[-1] >= 10)
        )
        sums = {k: a[k][ten].sum(0) for k in FLOW}
        idx = np.flatnonzero(mask & np.isfinite(sums["A"]))
        df = pd.DataFrame(
            {
                "t": t,
                "date": days[t],
                "code": codes[idx],
                "P": hit[idx],
                "r10": 100 * (c[-1, idx] / c[0, idx] - 1),
                "r1": 100 * daily[-1, idx],
                "sign": np.sign(c[-1, idx] - a["o"][t, idx]),
                "amount": amt[idx],
            }
        )
        for k in FLOW:
            df[k] = sums[k][idx].astype(int)
            df["next" + k] = a[k][t + 1 : t + 6, idx].sum(0)
        df["B"] = (df.F > 0) & (df["T"] > 0)
        df["N"] = (df.F <= 0) & (df["T"] <= 0)
        for prefix, lag in [("", 1), ("late", 2)]:
            for k, v in trades(a, t, idx, lag).items():
                df[prefix + k] = v
        frames.append(df)
    return pd.concat(frames, ignore_index=True)


def match(tr, co):
    out = []
    for t, tx in tr.groupby("t"):
        cy = co[co.t == t].sort_values("code")
        if cy.empty:
            continue

        def gap(k, tx=tx, cy=cy):
            return np.abs(tx[k].to_numpy()[:, None] - cy[k].to_numpy())

        am = np.abs(
            np.log(tx.amount.to_numpy()[:, None] / cy.amount.to_numpy())
        ) / np.log(3)
        dx = gap("r10") / 4
        dy = gap("r1") / 2
        scores = dx**2 + dy**2 + am**2
        scores[
            (gap("sign") != 0) | (dx > 1 + 1e-12) | (dy > 1 + 1e-12) | (am > 1 + 1e-12)
        ] = np.inf
        js = np.argmin(scores, axis=1)
        ok = np.isfinite(scores.min(1))
        out.extend(zip(tx.index[ok], cy.index[js[ok]]))
    return np.asarray(out, int).reshape(-1, 2)


def weights(n):
    rng = np.random.default_rng(266)
    starts = rng.integers(n, size=(9999, (n + 9) // 10, 1))
    cols = ((starts + np.arange(10)) % n).reshape(9999, -1)[:, :n]
    w = np.zeros((9999, n), int)
    np.add.at(w, (np.arange(9999)[:, None], cols), 1)
    return w.astype(float)


def estimate(values, W):
    ok = np.isfinite(values)
    m = values[ok].mean()
    z = np.where(ok, values - m, 0)
    variance = z @ z + sum(2 * (1 - i / 11) * (z[i:] @ z[:-i]) for i in range(1, 11))
    den = W @ ok
    sample = (W @ z)[den > 0] / den[den > 0]
    return {
        "diff": m,
        "t": float(m * ok.sum() / np.sqrt(variance)) if variance > 1e-15 else None,
        "ci": (m + np.quantile(sample, [0.025, 0.975])).tolist(),
        "p": (1 + int((sample >= m).sum())) / (len(sample) + 1),
    }


def holm(ps):
    h = {}
    old = 0
    for j, k in enumerate(sorted(ps, key=ps.get)):
        old = max(old, min(1, ps[k] * (len(ps) - j)))
        h[k] = old
    return h


def summarize(df, pairs, days, W, split=20260401):
    x = df.loc[pairs[:, 0]].reset_index(drop=True)
    y = df.loc[pairs[:, 1]].reset_index(drop=True)

    def day(data):
        return data.groupby(x.date).mean().reindex(days)

    daily = day(x[["net", "gross", "raw", "latenet", "stress"]])
    daily["control"] = day(y.net)
    daily["diff"] = day(x.net - y.net)
    daily["vsGross"] = day(x.net - y.gross)
    daily["lateVsGross"] = day(x.latenet - y.lategross)
    daily["stressVsGross"] = day(x.stress - y.gross)
    r = estimate(daily["diff"].values, W)
    r.update(daily.mean().to_dict())
    r.update(
        n=len(x),
        unique_controls=y[["date", "code"]].drop_duplicates().shape[0],
        days=int(daily.net.count()),
        early=daily.loc[: split - 1, "diff"].mean(),
        late=daily.loc[split:, "diff"].mean(),
        trimmed=daily["diff"].dropna().sort_values().iloc[:-3].mean(),
        counts={
            k: [int(x[k].sum()), int(y[k].sum())]
            for k in [
                "skip",
                "loss",
                "wait",
                "adjusted",
                "lateskip",
                "lateloss",
                "latewait",
            ]
        },
    )
    out = {}
    for prefix in ["", "next"]:
        for k in FLOW + ["B"]:

            def flag(d, k=k, prefix=prefix):
                if k == "B":
                    return (d[prefix + "F"] > 0) & (d[prefix + "T"] > 0)
                return d[prefix + k] > 0

            ok = x[prefix + "A"].notna() & y[prefix + "A"].notna()
            left = 100 * flag(x).astype(float).where(ok)
            right = 100 * flag(y).astype(float).where(ok)
            diff = day(left - right)
            st = estimate(diff.to_numpy(), W)
            st.update(
                treated=day(left).mean(),
                control=day(right).mean(),
                n=int(ok.sum()),
                early=diff.loc[: split - 1].mean(),
                late=diff.loc[split:].mean(),
            )
            if k != "B":
                st["flat"] = [
                    day(100 * (v[prefix + k] == 0).astype(float).where(ok)).mean()
                    for v in (x, y)
                ]
            out[prefix + k] = st
    r["flows"] = out
    return r, daily


def save(frame, name, root=ROOT):
    (root / name).write_bytes(
        gzip.compress(frame.to_csv(index=False, float_format="%.12g").encode(), mtime=0)
    )


def main(root=ROOT, split=20260401):
    days, codes, a = load(root)
    df = panel(days, codes, a)
    axis = days[10:-9]
    W = weights(len(axis))
    res = {
        "calendar": days.tolist(),
        "eligible": len(df),
        "codes": int(df.code.nunique()),
        "rules": {},
    }
    pairs = []
    daily = []
    for k, signal, base in [
        ("P", df.P, ~df.P),
        ("B", df.B, ~df.B),
        ("PB", df.P & df.B, df.P & ~df.B),
        ("PN", df.P & df.N, df.P & ~df.N),
    ]:
        tr = df[signal]
        pair = match(tr, df[base])
        r, table = summarize(df, pair, axis, W, split)
        r.update(
            signals=len(tr),
            rawMeans=tr.groupby("date")[["net", "gross"]].mean().mean().to_dict(),
        )
        pairs.append(pd.DataFrame({"rule": k, "left": pair[:, 0], "right": pair[:, 1]}))
        daily.append(table.assign(rule=k).rename_axis("date").reset_index())
        res["rules"][k] = r
    adj = holm({k: r["p"] for k, r in res["rules"].items()})
    for k, r in res["rules"].items():
        r["holm"] = adj[k]
        r["watch"] = bool(
            r["days"] >= 50
            and r["n"] >= 300
            and r["diff"] >= 0.3
            and r["t"] >= 3
            and adj[k] <= 0.05
            and min(
                r[f]
                for f in (
                    "early",
                    "late",
                    "trimmed",
                    "net",
                    "latenet",
                    "stress",
                    "vsGross",
                    "lateVsGross",
                    "stressVsGross",
                )
            )
            > 0
            and not any(r["counts"]["loss"] + r["counts"]["lateloss"])
        )
        print(k, {n: v for n, v in r.items() if n != "flows"})
    save(df.rename_axis("id").reset_index(), "signals.csv.gz", root)
    save(pd.concat(pairs), "pairs.csv.gz", root)
    save(pd.concat(daily), "daily.csv.gz", root)
    (root / "results.json").write_text(
        json.dumps(res, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
