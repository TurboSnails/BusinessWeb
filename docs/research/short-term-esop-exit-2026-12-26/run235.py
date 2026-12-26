"""Trade the frozen title screens. Outcomes and PDF evidence never select an order."""

import gzip
import json
import re
import sys

import pandas as pd

from source235 import END, GROUPS, HERE, RULES, START, source

PREV = HERE.parent / "short-term-stake-2026-12-25"
sys.path.insert(0, str(PREV))
import stake215 as lib

base = lib.base
REFS = lib.REFS


def write(name, obj):
    data = (
        json.dumps(
            obj,
            ensure_ascii=False,
            allow_nan=False,
            indent=2,
            default=lambda a: a.item(),
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(data)


def save(name, f):
    (HERE / name).write_bytes(gzip.compress(f.to_csv(index=False).encode(), mtime=0))


def align(tags, m):
    frame = pd.DataFrame([r for r in tags if r["group"] in GROUPS])
    frame["date"] = pd.to_datetime(frame.date)
    assert (
        pd.Timestamp(START)
        <= frame.date.min()
        <= frame.date.max()
        <= pd.Timestamp(END)
        < lib.CUT
    )
    frame["t"] = m.days.searchsorted(frame.date, side="right") - 1
    frame["j"] = m.codes.get_indexer(frame.code)
    frame["day"] = m.days[frame.t]
    frame["buy"] = m.days[frame.t + 1]
    frame["weekend"] = frame.date > frame.day
    frame = frame.sort_values(["date", "id"]).reset_index(drop=True)
    frame["absent"] = frame.j < 0
    frame["duplicate"] = frame.duplicated(["t", "code"])
    assert (frame.day <= frame.date).all() and (frame.buy > frame.date).all()
    return frame


def mark(e):
    e["p2"] = e.V.copy()
    for k, g in zip("UWXA", GROUPS, strict=True):
        e[k] = e.group == g
    e["V"] = e.p2 & e.A
    e["Q"] = e.Q & e.A
    assert (e[list("UWXA")].sum(axis=1) == 1).all()
    return e


def first_only(e):
    last = {}
    keep = []
    for r in e.sort_values(["t", "id"]).itertuples():
        if r.t - last.get(r.code, -100) >= 20:
            keep.append(r.Index)
            last[r.code] = r.t
    return e.loc[keep]


def label(title):
    head = title.split("员工持股计划")[0]
    stage = re.findall(r"第([0-9一二三四五六七八九十]+)期", head)
    if stage:
        x = stage[-1]
        if x.isdecimal():
            return "phase" + str(int(x))
        digits = "零一二三四五六七八九十"
        if x in digits and len(x) == 1:
            return "phase" + str(digits.index(x))
        return "phase" + x
    year = re.findall(r"(20[0-9]{2})年", head)
    return "year" + year[-1] if year else ""


def future(frame):
    x = frame.copy()
    x["plan"] = x.title.map(label)
    hist = (
        x[(x.group == "sold") & (x.plan != "")]
        .groupby(["code", "plan"])
        .date.apply(set)
        .to_dict()
    )
    y = x[(x.group != "sold") & (x.date <= pd.Timestamp(END) - pd.DateOffset(days=180))]
    out = {}
    for name, g in y.groupby("group"):
        f = g[g.plan != ""].copy()
        f["sale"] = [
            min(
                (
                    d
                    for d in hist.get((r.code, r.plan), ())
                    if 0 < (d - r.date).days <= 180
                ),
                default=pd.NaT,
            )
            for r in f.itertuples()
        ]
        out[name] = {
            "complete": len(g),
            "labeled": len(f),
            "sale": int(f.sale.notna().sum()),
        }
        save("follow_" + name + ".csv.gz", f[["code", "date", "id", "plan", "sale"]])
    return out


def repeat_summary(e):
    u = first_only(e)
    h = u.dropna(subset=REFS).groupby("buy")[["net", *REFS]].mean()
    return {"n": len(u), "dates": len(h), **h.mean().to_dict()}


def account(m, e, ref, op, delay):
    trades, curve, summary = lib.account(m, e, ref, op, delay=delay)
    cross = lib.simulate(m, e, ref, op, delay=delay)
    assert (
        abs(summary["nav"] - cross["nav"]) < 1e-6
        and summary["counts"] == cross["counts"]
    )
    assert summary["end_positions"] == 0
    return trades, curve, summary


def describe(e):
    x = e[e.A & e.pattern_valid & e.pattern_other.notna()]
    out = {}
    for name, sel in [("all", x), ("yes", x[x.V]), ("no", x[~x.V])]:
        y = sel.dropna(subset=REFS)
        day = y.groupby("day")[
            ["net", "style", "industry", "tape", "gap", "p2", "pattern_other"]
        ].mean()
        out[name] = {"n": len(y), "days": len(day), **day.mean().to_dict()}
    return out


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    tags, audit = source()
    print(audit, flush=True)
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    a = align(tags, m)
    z = a[~(a.absent | a.duplicate)]
    assert z.t.max() + lib.H + 22 <= m.last
    e = mark(lib.price(m, z))
    a["eligible"] = a.id.isin(e.id)
    audit.update(
        accepted=len(a),
        absent=int(a.absent.sum()),
        duplicate=int(a.duplicate.sum()),
        eligible=len(e),
    )
    print(audit, flush=True)
    save("selection.csv.gz", a)
    save("events.csv.gz", e.drop(columns=["D"]))
    ref, op = lib.matrix(m)
    reports = {}
    alltrades = []
    curves = []
    for key in RULES:
        sample = e[e[key]]
        r = base.evaluate(m, sample)
        r["first"] = repeat_summary(sample)
        matched = sample.dropna(subset=REFS)
        gap = (
            matched.dropna(subset=["gap", "gap_style"])
            .groupby("day")[["gap", "gap_style"]]
            .mean()
        )
        if r["dates"] < 11:
            r.update(p=1.0, screen=False)
        r.update(
            gap=gap.gap.mean(),
            gap_style=gap.gap_style.mean(),
            gap_days=len(gap),
            drop_net=matched.groupby("day").net.mean().sort_values().iloc[:-10].mean()
            if r["dates"] > 10
            else None,
            stress=matched.groupby("day").stress.mean().mean(),
        )
        for d, name in enumerate(("account", "late_account")):
            trades, c, r[name] = account(m, sample, ref, op, d)
            alltrades.append(trades.assign(rule=key, delay=d))
            curves.append(c.reset_index(names="date").assign(rule=key, delay=d))
        reports[key] = r
        print(
            key,
            r["n"],
            r["dates"],
            r.get("net"),
            r["p"],
            r["account"]["nav"],
            flush=True,
        )
    for key, p in lib.holm({k: r["p"] for k, r in reports.items()}).items():
        r = reports[key]
        r.update(
            holm=p,
            watch=bool(
                r["screen"]
                and p <= 0.05
                and min(r[a]["net_profit"] for a in ("account", "late_account")) > 0
            ),
        )
    save("orders.csv.gz", pd.concat(alltrades))
    save("curves.csv.gz", pd.concat(curves))
    write(
        "results.json",
        {
            "audit": audit,
            "tests": reports,
            "pattern": describe(e),
            "followup": future(a),
        },
    )


if __name__ == "__main__":
    main()
