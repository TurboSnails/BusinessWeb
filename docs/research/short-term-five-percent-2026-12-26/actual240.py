"""Crossing-day evidence, never available to select an earlier order."""

import numpy as np
import pandas as pd

from run240 import ERRATA, HERE, align, base, lib, save, tags

METRICS = ["p2", "prior", "up", "down"]
FIRST = "1201759546"
LAST = "1201765351"


def dated(a, correct):
    b = a[a.B & a.actual.notna()].copy()
    if correct:
        b.loc[b.id == FIRST, "actual"] = b.loc[b.id == LAST, "actual"].iloc[0]
        b = b[~b.id.isin(ERRATA)]
    return b.sort_values(["date", "id"]).drop_duplicates(["code", "actual"])


def candles(c, v, s, i, j):
    ok = np.isfinite(v[i - 11 : i + 1, j]).all(0) & (c[i - 11 : i + 1, j] > 0).all(0)

    def p2(t):
        return base.patterns(
            v[t - 10 : t + 1, j], s[t - 10 : t + 1, j], c[t - 59 : t + 1, j]
        )[0][2]

    pos = (s[i, j] > 0) & (v[i, j] > v[i - 1, j])
    neg = (s[i, j] < 0) & (v[i, j] < v[i - 1, j])
    return ok, np.column_stack([p2(i), p2(i - 1), pos, neg]).astype(float)


def signed_ratio(x, y):
    return x / y - 1 if x > 0 and y > 0 else np.nan


def analyze(m, b, v, s):
    rows = []
    for r in b.itertuples():
        i = m.days.get_indexer([r.actual])[0]
        j = r.j
        rec = {
            "code": r.code,
            "id": r.id,
            "actual": r.actual,
            "date": r.date,
            "interval": r.interval,
            "day_qty": r.day_qty,
            "aligned": False,
        }
        if i < 60 or j < 0:
            rows.append(rec)
            continue
        assert i <= r.t
        own = np.array([j])
        valid, pat = candles(m.c, v, s, i, own)
        share = r.day_qty / v[i, j] if v[i, j] > 0 else np.nan
        rec.update(
            aligned=True,
            inpool=bool(m.pool[i, j]),
            valid=bool(valid[0]),
            volume=v[i, j],
            part=share,
            sign=int(s[i, j]),
            multiple=v[i, j] / v[i - 1, j] if v[i - 1, j] > 0 else np.nan,
            pre=signed_ratio(m.c[i - 1, j], m.c[i - 11, j]),
            on=signed_ratio(m.c[i, j], m.c[i - 1, j]),
            lag=r.t - i,
            until=signed_ratio(m.c[r.t, j], m.c[i, j]),
            gap=signed_ratio(m.o[r.t + 1, j], m.c[r.t, j]),
        )
        if not valid[0]:
            rows.append(rec)
            continue
        rec.update(dict(zip(METRICS, pat[0], strict=True)))
        if m.pool[i, j]:
            excluded = b.loc[b.actual == r.actual, "j"]
            names = np.flatnonzero(m.pool[i] & (m.group[i] == m.group[i, j]))
            names = names[~np.isin(names, excluded)]
            good, peers = candles(m.c, v, s, i, names)
            ret = m.c[i, names] / m.c[i - 1, names] - 1
            close = (
                good & (abs(ret - rec["on"]) <= 0.01 + 1e-10) & (s[i, names] == s[i, j])
            )
            for tag, which in [("style", good), ("strict", close)]:
                rec[tag + "_n"] = int(which.sum())
                if which.sum() >= 5:
                    rec.update(
                        {
                            tag + "_" + k: a
                            for k, a in zip(METRICS, peers[which].mean(0), strict=True)
                        }
                    )
        rows.append(rec)
    return pd.DataFrame(rows)


def frequency(z):
    ans = {"n": len(z)}
    for k in METRICS:
        ans[k] = z[k].mean()
    for name in ("style", "strict"):
        sel = z[z[name + "_n"] >= 5]
        ans[name] = {
            "n": len(sel),
            **{
                k: {
                    "hit": sel[k].mean(),
                    "peer": sel[name + "_" + k].mean(),
                    "diff": (sel[k] - sel[name + "_" + k]).mean(),
                }
                for k in METRICS
            },
        }
    return ans


def stats(x, events):
    good = x[x.inpool.eq(True) & x.valid.eq(True)]
    out = {
        "events": len(x),
        "aligned": x.aligned.sum(),
        "valid": x.valid.sum(),
        "pool": frequency(good),
    }
    sub = x[x.part.between(0, 1)]
    out["quantity"] = {
        "known": x.day_qty.notna().sum(),
        "n": len(sub),
        "over_100": int((x.part > 1).sum()),
        "median": sub.part.median(),
        "under_1": int((sub.part < 0.01).sum()),
        "p2": sub.p2.sum(),
        "p2_n": sub.p2.notna().sum(),
        "up": sub.up.sum(),
        "up_n": sub.up.notna().sum(),
    }
    for group, w in [("all", x[x.valid.eq(True)]), ("ten", sub[sub.part >= 0.1])]:
        out[group] = {"n": len(w), **{k: w[k].mean() for k in METRICS}}
    a = good.merge(
        events[["id", "net", "gross", "status"]], on="id", validate="1:1"
    ).dropna(subset=["gap", "on", "pre", "until"])
    out["bridge"] = {
        "n": len(a),
        "codes": a.code.nunique(),
        "names": a.id.tolist(),
        **a[["pre", "on", "until", "gap", "gross", "net", "lag"]].mean().to_dict(),
    }
    return out


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    a = align(m, tags()[0])
    v, s = base.raw_tape(m)
    f = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str})
    out = {}
    for flag, label in [(False, "raw"), (True, "corrected")]:
        x = analyze(m, dated(a, flag), v, s)
        save(label + ".csv.gz", x)
        out[label] = stats(x, f)
        out[label + "_single"] = stats(x[~x.interval], f)
    save("actual.json", out)


if __name__ == "__main__":
    main()
