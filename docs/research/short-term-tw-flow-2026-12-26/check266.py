"""Row-wise replay on the same source panel. Two halves, spaced matches, opposite examples."""

import json
import statistics
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent


def close(a, b):
    assert abs(a - b) < 1e-7, (a, b)


def recompute(rows, i, lag):
    start = i + lag
    first = rows[start]
    if first is None or first.o <= 0 or not rows[start - 1]:
        return 0.0
    basis = first.base or rows[start - 1].c
    if basis <= 0 or 100 * first.o >= 109 * basis - 1e-8:
        return 0.0
    units = 1 / (first.o * 1.001 * 1.001425)
    for j in range(start + 1, start + 8):
        r = rows[j]
        if not r:
            continue
        if r.ref:
            units *= r.pre / r.ref
        if j < start + 5 or not rows[j - 1]:
            continue
        if (r.base or rows[j - 1].c) > 0 and r.o * 100 > 91 * (
            r.base or rows[j - 1].c
        ) + 1e-8:
            return 100 * (units * r.o * 0.999 * 0.995575 - 1)
    return -100.0


def verify(frame, events, days):
    found = {}
    for code, grp in frame.groupby("code"):
        m = {r.date: r for r in grp.itertuples()}
        rows = [m.get(d) for d in days]
        for i in range(10, len(days) - 9):
            win = rows[i - 10 : i + 1]
            if any(
                not r
                or not (
                    r.vol > 0
                    and r.amt > 0
                    and 0 < r.l <= r.o <= r.h
                    and r.l <= r.c <= r.h
                )
                for r in win
            ):
                continue
            if win[-1].c < 10 or statistics.median(r.amt for r in win[1:]) < 5e7:
                continue
            if any(
                r.pre or np.isnan(r.A) or abs(r.c / win[j].c - 1) > 0.101000000001
                for j, r in enumerate(win[1:])
            ):
                continue
            ups = [j for j in range(1, 11) if win[j].c > win[j].o]
            dns = [j for j in range(1, 11) if win[j].c < win[j].o]
            if min(len(ups), len(dns)) < 3:
                continue
            p = (
                sum(win[j].vol > win[j - 1].vol for j in ups) * 3 >= len(ups) * 2
                and sum(win[j].vol < win[j - 1].vol for j in dns) * 3 >= len(dns) * 2
                and sum(win[j].vol for j in ups) * len(dns) * 10
                >= sum(win[j].vol for j in dns) * len(ups) * 13
            )
            f = {}
            for k in "FTDA":
                part = [getattr(r, k) for r in win[1:]]
                f[k] = sum(part)
                f["two" + k] = min(sum(part[:5]), sum(part[5:])) > 0
            f["twoB"] = f["twoF"] and f["twoT"]
            f["P"] = p
            f["net"] = recompute(rows, i, 1)
            f["latenet"] = recompute(rows, i, 2)
            found[days[i], code] = f
    assert len(found) == len(events)
    flags = []
    for r in events.itertuples():
        v = found[r.date, r.code]
        assert (
            r.P == v["P"]
            and r.B == (v["F"] > 0 and v["T"] > 0)
            and r.N == (v["F"] <= 0 and v["T"] <= 0)
        )
        for k in ("F", "T", "D", "A", "net", "latenet"):
            close(getattr(r, k), v[k])
        flags.append([v["two" + k] for k in "FTDAB"])
    return pd.DataFrame(flags, columns=["two" + k for k in "FTDAB"])


def describe(x, y):
    out = {}
    for k in ["F", "T", "A", "B", "twoF", "twoT", "twoA", "twoB"]:
        m = 100 * (x[k] > 0).astype(float).groupby(x.date).mean()
        n = 100 * (y[k] > 0).astype(float).groupby(x.date).mean()
        out[k] = [float(m.mean()), float(n.mean()), float((m - n).mean())]
    return {"pairs": len(x), "days": int(x.date.nunique()), "rates": out}


def examples(s):
    opposite = []
    for d, g in s[s.P].groupby("date"):
        sell = g[(g.F < 0) & (g["T"] < 0)]
        if not len(sell):
            continue
        for p in g[g.B].itertuples():
            dist = []
            for q in sell.itertuples():
                if p.sign != q.sign:
                    continue
                u = abs(p.r10 - q.r10) / 4
                v = abs(p.r1 - q.r1) / 2
                w = abs(np.log(p.amount / q.amount)) / np.log(3)
                if max(u, v, w) <= 1 + 1e-10:
                    dist.append((float(u * u + v * v + w * w), int(d), p.code, q.code))
            if dist:
                opposite.append(min(dist))
    return sorted(opposite)


def main():
    src = json.loads((ROOT / "source.json").read_text())
    results = json.loads((ROOT / "results.json").read_text())
    frame = pd.read_csv(ROOT / "panel.csv.gz")
    s = pd.read_csv(ROOT / "signals.csv.gz")
    p = pd.read_csv(ROOT / "pairs.csv.gz")
    assert (s.id == s.index).all()
    flags = verify(frame, s, results["calendar"])
    s = pd.concat([s, flags], axis=1)
    report = {
        "days": int(frame.date.nunique()),
        "rows": len(frame),
        "codes": int(frame.code.nunique()),
        "missing": int(frame.F.isna().sum()),
        "ex": int((frame.ref > 0).sum()),
        "checked": len(s),
        "source": {},
        "differences": {},
    }
    for k in ["price", "institutional"]:
        subset = {
            name[len(k) :]: v
            for name, v in src.items()
            if name.startswith(k) and "reason" in v
        }
        report["source"][k] = {
            "days": len(subset),
            "reasons": dict(Counter(v["reason"] for v in subset.values())),
            "rows": sum(v["official"] for v in subset.values()),
            "overlap": sum(v["overlap"] for v in subset.values()),
            "fields": np.sum([v["fields"] for v in subset.values()], 0).tolist(),
            "differences": {
                d: v["mismatch"] for d, v in subset.items() if v["mismatch"]
            },
        }
    report["unfilled"] = {}
    # Post-result explanation of why PB raw and matched averages differ.
    pb = s[s.P & s.B].copy()
    pb["matched"] = pb.id.isin(p.loc[p.rule == "PB", "left"])
    report["supportPB"] = {}
    for keep, sub in pb.groupby("matched"):
        report["supportPB"][str(keep)] = {
            "n": len(sub),
            "days": int(sub.date.nunique()),
            "median10": float(sub.r10.median()),
            "medianAmount": float(sub.amount.median()),
            "meanNet": float(sub.net.mean()),
            "dateNet": float(sub.groupby("date").net.mean().mean()),
        }
    for k, g in p.groupby("rule"):
        x = s.loc[g.left].reset_index(drop=True)
        y = s.loc[g.right].reset_index(drop=True)
        assert (x.date == y.date).all() and (x.sign == y.sign).all()
        assert (
            abs(x.r10 - y.r10).max() <= 4.000001 and abs(x.r1 - y.r1).max() <= 2.000001
        )
        assert abs(np.log(x.amount / y.amount)).max() <= np.log(3) + 1e-10
        if k == "P":
            assert x.P.all() and not y.P.any()
        if k == "B":
            assert x.B.all() and not y.B.any()
        if k == "PB":
            assert x.P.all() and y.P.all() and x.B.all() and not y.B.any()
        if k == "PN":
            assert x.P.all() and y.P.all() and x.N.all() and not y.N.any()
        r = results["rules"][k]
        daily = x.groupby("date").net.mean() - y.groupby("date").net.mean()
        close(r["diff"], statistics.mean(daily))
        report["differences"][k] = float(daily.mean())
        affected = x.loss | y.loss
        if affected.any():
            unfilled = []
            for i in x.index[affected]:
                q = x.loc[i] if x.loss[i] else y.loc[i]
                ts = results["calendar"][int(q.t) + 6 : int(q.t) + 9]
                blocked = frame.loc[
                    (frame.code == q.code) & frame.date.isin(ts),
                    ["date", "o", "h", "l", "c"],
                ]
                unfilled.append(
                    {
                        "date": int(q.date),
                        "code": int(q.code),
                        "treated": bool(x.loss[i]),
                        "bars": blocked.to_numpy().tolist(),
                    }
                )
            report["unfilled"][k] = {
                "cases": unfilled,
                "exclude": float(
                    (x.net - y.net).where(~affected).groupby(x.date).mean().mean()
                ),
            }
        if k == "P":
            report["all"] = describe(x, y)
            last = {}
            keep = []
            for row in x.itertuples():
                if row.t - last.get(row.code, -20) >= 15:
                    keep.append(row.Index)
                    last[row.code] = row.t
            report["spaced"] = describe(x.loc[keep], y.loc[keep])
            for key in ["F", "T", "A", "B"]:
                close(report["all"]["rates"][key][2], r["flows"][key]["diff"])
    cases = examples(s)
    report["examples"] = len(cases)
    report["closest"] = cases[:1]
    (ROOT / "examples.json").write_text(json.dumps(cases, indent=1) + "\n")
    (ROOT / "check.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
