"""Row-wise replay and paired diagnostics. Missing future flow never filters returns."""

import json

import numpy as np
import pandas as pd
from run318 import PRIOR, ROOT, engine

# isort: split
import check266


def spaced(x):
    last = {}
    keep = []
    for r in x.itertuples():
        if r.t - last.get(r.code, -15) >= 15:
            keep.append(r.Index)
            last[r.code] = r.t
    return keep


def contrast(x, y, axis, W):
    assert x.index.equals(y.index) and x.date.equals(y.date)

    def compare(l, r):
        pair = pd.DataFrame({"left": l, "right": r}).dropna()
        days = pair.groupby(x.date).mean().reindex(axis)
        diff = (days.left - days.right).to_numpy()
        return dict(
            n=len(pair),
            days=int(days.left.count()),
            treated=days.left.mean(),
            control=days.right.mean(),
            **engine.estimate(diff, W),
        )

    out = {}

    def flag(df, key, prefix):
        if key == "B":
            return (df[prefix + "F"] > 0) & (df[prefix + "T"] > 0)
        return df[prefix + key] > 0

    future = x.nextA.notna() & y.nextA.notna()
    for key in "FTDAB":
        out[key] = compare(flag(x, key, "") * 100, flag(y, key, "") * 100)
        out["two" + key] = compare(x["two" + key] * 100, y["two" + key] * 100)
        out["next" + key] = compare(
            (flag(x, key, "next") * 100).where(future),
            (flag(y, key, "next") * 100).where(future),
        )
    bought = future & (x.A > 0) & (y.A > 0)
    out["continue"] = compare(
        ((x.nextA > 0) * 100).where(bought), ((y.nextA > 0) * 100).where(bought)
    )
    out["share"] = compare(x.share, y.share)
    return out


def replay(root):
    s = pd.read_csv(root / "signals.csv.gz")
    p = pd.read_csv(root / "pairs.csv.gz")
    frame = pd.read_csv(root / "panel.csv.gz")
    r = json.loads((root / "results.json").read_text())
    calendar = r["calendar"]
    assert sorted(frame.date.unique()) == calendar and (s.index == s.id).all()
    flags = check266.verify(frame, s, calendar)
    s = pd.concat([s, flags], axis=1)
    days, codes, a = engine.load(root)
    i = s.t.to_numpy()
    j = np.searchsorted(codes, s.code)
    assert np.array_equal(days[i], s.date) and np.array_equal(codes[j], s.code)
    s["share"] = s.A * 100 / sum(a["vol"][i - b, j] for b in range(10))
    for k in "FTDA":
        np.testing.assert_allclose(
            s["next" + k], sum(a[k][i + b, j] for b in range(1, 6)), atol=0
        )
    axis = days[10:-9]
    W = engine.weights(len(axis))
    result = {
        "rows": len(frame),
        "checked": len(s),
        "missing": int(frame.F.isna().sum()),
        "ex": int((frame.pre > 0).sum()),
        "rules": {},
    }
    for key, g in p.groupby("rule"):
        x = s.loc[g.left].reset_index(drop=True)
        y = s.loc[g.right].reset_index(drop=True)
        assert x.id.is_unique and x.t.is_monotonic_increasing
        assert x.date.equals(y.date) and x.sign.equals(y.sign)
        assert (
            abs(x.r10 - y.r10).max() <= 4.000001 and abs(x.r1 - y.r1).max() <= 2.000001
        )
        assert abs(np.log(x.amount / y.amount)).max() <= np.log(3) + 1e-9
        k = key[-1]
        assert x[k].all() and not y[k].any()
        if len(key) > 1:
            assert x.P.all() and y.P.all()
        daily = x.groupby("date").net.mean() - y.groupby("date").net.mean()
        body = r["rules"][key]
        assert len(daily) == body["days"] and len(g) == body["n"]
        split = 20251001 if root == ROOT else 20260401
        for field, col in [
            ("diff", daily),
            ("early", daily[daily.index < split]),
            ("late", daily[daily.index >= split]),
        ]:
            check266.close(body[field], col.mean())
        result["rules"][key] = daily.mean()
        # Post hoc sensitivity only, never exclude these from the registered comparison.
        ok = ~(x.loss | y.loss)
        a1 = x[ok].groupby("date").net.mean()
        b1 = y[ok].groupby("date").net.mean()
        result.setdefault("withoutBlocked", {})[key] = {
            "removed": int((~ok).sum()),
            "days": len(a1),
            "net": a1.mean(),
            "diff": (a1 - b1).mean(),
            "blockedCodes": sorted(
                set(x.loc[x.loss, "code"].tolist() + y.loc[y.loss, "code"].tolist())
            ),
        }
        if key == "P":
            keep = spaced(x)
            result["all"] = contrast(x, y, axis, W)
            result["spaced"] = contrast(x.loc[keep], y.loc[keep], axis, W)
            for metric, b in body["flows"].items():
                for col in ("diff", "treated", "control", "n"):
                    check266.close(result["all"][metric][col], b[col])
    return result


if __name__ == "__main__":
    d = {"318": replay(ROOT), "266": replay(PRIOR)}
    (ROOT / "checks.json").write_text(json.dumps(d, indent=2, allow_nan=False) + "\n")
