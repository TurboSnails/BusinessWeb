"""Report paired means, dependence and split treatment. No change to the frozen decision."""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd
from study360 import HERE, RULES, SEGMENTS, base, weights


def compare(trades, path):
    cols = [
        "date",
        "rule",
        "code",
        "control",
        "gross",
        "net",
        "stress",
        "latenet",
        "cgross",
        "cnet",
        "cstress",
        "clatenet",
    ]
    idx = cols[:3]
    a = trades[cols].set_index(idx, verify_integrity=True).sort_index()
    b = (
        pd.read_csv(path)
        .rename(columns={"late": "latenet", "clate": "clatenet"})[cols]
        .set_index(idx, verify_integrity=True)
        .sort_index()
    )
    assert a.index.equals(b.index), a.index.symmetric_difference(b.index)
    assert a.control.fillna(-1).eq(b.control.fillna(-1)).all()
    delta = a.drop(columns="control").astype(float) - b.drop(columns="control").astype(
        float
    )
    np.testing.assert_allclose(
        a.iloc[:, 1:].to_numpy(float),
        b.iloc[:, 1:].to_numpy(float),
        atol=1e-9,
        rtol=0,
        equal_nan=True,
    )
    return {
        "rows": len(a),
        "paired": int(a.control.notna().sum()),
        "largestError": float(delta.abs().max().max()),
    }


def splits(x, frame, dates, all_days):
    # Reprice all failed exits as described in CHECK.md. Never overwrite original orders.
    failed = []
    updates = x.copy()
    for member in ["", "c"]:
        for lag, pref in [(1, ""), (2, "late")]:
            name = member + pref
            for idx, row in x.loc[x[name + "loss"].eq(True)].iterrows():
                code = int(row.control if member else row.code)
                t = int(row.t)
                assert all_days[t] == row.date
                tape = frame[frame.code == code].set_index("date").reindex(all_days)
                d = {
                    "signal": int(row.date),
                    "code": code,
                    "side": "control" if member else "chosen",
                    "lag": lag,
                    "entry": int(all_days[t + lag]),
                    "due": int(all_days[t + lag + 5]),
                    "last": int(all_days[t + lag + 7]),
                    "price": float(tape.o.iloc[t + lag]),
                }
                if (code, d["last"] // 100) in [(2327, 202508), (4763, 202506)]:
                    start, restart, ratio, opening = (
                        (20250814, 20250825, 4, 142.0)
                        if code == 2327
                        else (20250619, 20250630, 10, 90.2)
                    )
                    assert member and start <= d["due"] <= d["last"] < restart
                    assert tape.loc[start : restart - 1].o.isna().all()
                    assert tape.at[restart, "o"] == opening
                    j = tape.index.get_loc(restart)
                    why = "换股停牌"
                else:
                    assert d["due"] == 20250407
                    ratio = 1
                    basis = tape.base.where(tape.base > 0, tape.c.shift())
                    relative = tape.o / basis
                    assert (
                        relative.iloc[t + lag + 5 : t + lag + 8]
                        .between(0, 0.91 + 1e-10)
                        .all()
                    )
                    j = next(
                        i
                        for i in range(t + lag + 8, len(tape))
                        if relative.iloc[i] > 0.91 + 1e-10
                    )
                    why = "连续低开"
                assert not tape.pre.iloc[t + lag + 1 : j + 1].gt(0).any()
                price = float(tape.o.iloc[j])
                mult = ratio * price / d["price"]
                d.update(
                    reason=why,
                    restart=int(all_days[j]),
                    opening=price,
                    gross=100 * (mult - 1),
                    net=100
                    * (mult * 0.999 * (1 - 0.001425 - 0.003) / 1.001 / 1.001425 - 1),
                )
                assert row[name + "gross"] == -100 and row[name + "net"] == -100
                for field in ["gross", "net"]:
                    updates.loc[idx, name + field] = d[field]
                failed.append(d)
    updates["main"] = updates.net - updates.cgross
    updates["lateDiff"] = updates.latenet - updates.clategross
    updates["equal"] = updates.net - updates.cnet
    recalc = (
        updates.groupby("date")[["main", "lateDiff", "equal", "net", "latenet"]]
        .mean()
        .reindex(dates)
    )
    recalc[["net", "latenet"]] = recalc[["net", "latenet"]].fillna(0.0)
    result = recalc.mean().to_dict()
    return {"failed": failed, "post": result}


def detail(x, frame, dates, all_days, W):
    y = x.loc[x.matched]
    m = (
        y.groupby("date")[["net", "cgross", "cnet", "pairfurther", "cfurther"]]
        .mean()
        .reindex(dates)
    )
    same = x.sort_values(["code", "t"]).groupby("code").t.diff().eq(1)
    odd = x[~x.matched].groupby("date").net.mean()
    return dict(
        matchedNet=float(m.net.mean()),
        baseline=float(m.cgross.mean()),
        baselineNet=float(m.cnet.mean()),
        unmatchedNet=float(odd.mean()) if len(odd) else None,
        unmatchedDays=len(odd),
        repeats=len(x) - int(x.code.nunique()),
        consecutive=int(same.sum()),
        peak=int(x.code.value_counts().max()),
        continuation=base.estimate((m.pairfurther - m.cfurther).to_numpy(), W),
        **splits(x, frame, dates, all_days),
    )


def checks():
    orders = pd.read_csv(HERE / "orders.csv.gz")
    days = pd.read_csv(HERE / "days.csv.gz")
    results = json.loads((HERE / "results.json").read_text())
    out = {}
    with TemporaryDirectory() as tmp:
        for seg, p in SEGMENTS.items():
            pieces = orders.loc[orders.segment == seg]
            path = Path(tmp) / (seg + ".csv")
            subprocess.run(
                [
                    sys.executable,
                    str(HERE / "replica" / "replica360.py"),
                    str(p / "panel.csv.gz"),
                    str(path),
                ],
                check=True,
            )
            check = compare(pieces, path)
            frame = pd.read_csv(p / "panel.csv.gz")
            market = np.sort(frame.date.unique())
            dates = market[10:-9]
            W = weights(len(dates))
            stats = {}
            for key in RULES:
                x = pieces[pieces.rule == key]
                d = days[(days.segment == seg) & (days.rule == key)]
                s = results[seg]["stats"][key]
                assert d.date.tolist() == dates.tolist()
                diag = detail(x, frame, dates, market, W)
                for name, expected in [
                    ("main", diag["matchedNet"] - diag["baseline"]),
                    ("equal", diag["matchedNet"] - diag["baselineNet"]),
                    ("net", d.net.mean()),
                    ("main", d.main.mean()),
                ]:
                    assert abs(expected - s[name]) < 1e-10
                stats[key] = diag
            out[seg] = {"check": check, "stats": stats}
            print(seg, check, flush=True)
    return out


if __name__ == "__main__":
    (HERE / "checks.json").write_text(
        json.dumps(checks(), indent=2, allow_nan=False) + "\n"
    )
