"""Compare four precommitted allocation rankings within listing days."""

import json
import math
import sys
from collections import Counter, defaultdict
from fractions import Fraction
from statistics import mean

import numpy as np
import pandas as pd

from fetch197 import HERE, read, write

BOND = HERE.parent / "short-term-newcb-2026-12-25"
AUDIT = HERE.parent / "short-term-newcb-audit-2026-12-25"
sys.path.insert(0, str(AUDIT))
from account196 import calendars, run

RULES = ["S", "P", "R", "U"]
SPLIT = "2023-09-16"


def order(rows, key):
    def rank(r):
        return {
            "S": r["W"],
            "P": -Fraction(r["P"], r["face"]),
            "R": -r["W"],
            "U": Fraction(r["U"], r["face"]),
            "size": r["face"],
        }[key], r["code"]

    return sorted(rows, key=rank)


def compare(group, key):
    x, *others = order(group, key)
    small = order(group, "size")[0]
    out = {
        "date": x["date"],
        "code": x["code"],
        "size_choice": small["code"],
        "n": len(group),
        "filled": x["filled"],
        "gross": x["gross"],
        "net": x["net"],
        "double": x["double"],
        "intra": x["intra"],
        "after": x["after"],
        "siblings": mean(v["gross"] for v in others),
        "size": small["gross"],
        "both": x["net"] - mean(v["net"] for v in others),
        "intra_diff": x["intra"] - mean(v["intra"] for v in others),
        "after_diff": x["after"] - mean(v["after"] for v in others),
    }
    for v in ("siblings", "size"):
        out["diff_" + v] = out["net"] - out[v]
    return out


def stats(s, ds):
    y = s.reindex(ds)
    mu = s.mean()
    val = (y - mu).fillna(0).to_numpy()
    flag = y.notna().to_numpy(dtype=int)
    sigma = val @ val + 2 * sum(
        (1 - j / 21) * (val[j:] @ val[:-j]) for j in range(1, 21)
    )
    t = mu * len(s) / np.sqrt(sigma) if sigma > 1e-20 else None
    n = len(ds)
    idx = np.random.default_rng(197).integers(0, n, (9999, math.ceil(n / 21)))
    end = idx + 21
    end[:, -1] = idx[:, -1] + (n - 1) % 21 + 1

    def total(a):
        z = np.cumsum(np.r_[0.0, a, a[:20]])
        return (z[end] - z[idx]).sum(axis=1)

    denom = total(flag)
    delta = total(val)
    p = (
        (1 + int(((denom > 0) & (delta >= mu * denom)).sum()))
        / (1 + int((denom > 0).sum()))
        if t is not None
        else 1.0
    )
    return {
        "mean": mu,
        "t": t,
        "p": p,
        "trim": s.sort_values().iloc[:-10].mean(),
        "first": s[s.index < SPLIT].mean(),
        "later": s[s.index >= SPLIT].mean(),
    }


def infer(rows, ds):
    a = pd.DataFrame(rows).set_index("date")
    b = a[a.code != a.size_choice]
    out = {
        "days": len(a),
        "different": len(b),
        "when_different": b.diff_size.mean() if len(b) else None,
        "avg": a.mean(numeric_only=True).to_dict(),
        "fills": int(a.filled.sum()),
        "wins": int((a.net > 0).sum()),
    }
    for k in ("siblings", "size"):
        out[k] = stats(a["diff_" + k], ds)
        out[k]["stress"] = (a.double - a[k]).mean()
    out["p"] = max(out[k]["p"] for k in ("siblings", "size"))
    return out


def screen(z):
    return bool(
        z["days"] >= 100
        and z["avg"]["filled"] >= 0.85
        and z["avg"]["net"] > 0
        and z["account"]["after_interest"] > 0
        and z["holm"] <= 0.05
        and all(
            z[k]["mean"] >= 0.0025
            and (z[k]["t"] or 0) >= 3
            and min(z[k][v] for v in ["trim", "stress", "first", "later"]) > 0
            for k in ["siblings", "size"]
        )
    )


def mechanism(tab):
    z = pd.DataFrame(tab)
    group = [z.date.str[:4], z.code.str[:2]]
    z["priority"] = z.P / z.face
    z["miss"] = 1 - z.filled
    out = {}
    for k in ("W", "priority"):
        rank = z.groupby(group)[k].rank(method="average", pct=True)
        x = rank - rank.groupby(group).transform("mean")
        d = x @ x
        tests = {}
        for y in ("intra", "after", "miss", "net"):
            r = z[y] - z.groupby(group)[y].transform("mean")
            beta = x @ r / d
            residual = r - x * beta
            sums = (x * residual).groupby(z.date).sum()
            se = np.sqrt((sums @ sums) * len(sums) / (len(sums) - 1)) / d
            tests[y] = {"beta": beta, "se": se, "t": beta / se}
        out[k] = tests
    return {"n": len(z), "days": z.date.nunique(), "tests": out}


def prepare():
    issue = read(HERE / "supply.json.gz")
    trades = {x["code"]: x for x in read(AUDIT / "trades.json.gz")}
    dr = {}
    sessions = calendars()["all"]
    for pre in ["", "later_"]:
        archive = read(BOND / (pre + "quotes.json.gz"))
        for k, u in issue.items():
            if (
                k not in trades
                or u["status"] != "ok"
                or bool(pre) != (u["list"] >= SPLIT)
            ):
                continue
            raw = archive[k]
            d = u["list"]
            assert raw[0][0] == d and raw[1][0] == sessions[sessions.index(d) + 1], k
            ts = trades[k]
            assert ts["date"] == d and u["issue"] < u["published"] < d
            gross = ts.get("gross", 0.0)
            filled = int("buy" in ts)
            dr[k] = {
                **u,
                "date": d,
                "code": k,
                "filled": filled,
                "gross": gross,
                "intra": raw[0][2] / raw[0][1] - 1,
                "after": raw[1][2] / raw[0][2] - 1,
                "net": (1 + gross) * 0.9985 / 1.0015 - 1 if filled else 0.0,
                "double": (1 + gross) * 0.997 / 1.003 - 1 if filled else 0.0,
            }
    day = defaultdict(list)
    for k, r in issue.items():
        day[r["list"]].append(k)
    complete = []
    dropped = []
    for d, codes in sorted(day.items()):
        if len(codes) < 2:
            continue
        reasons = {
            k: issue[k]["status"] if issue[k]["status"] != "ok" else "price"
            for k in codes
            if k not in dr
        }
        if reasons:
            dropped.append({"date": d, "codes": codes, "reasons": reasons})
        else:
            complete.append([dr[k] for k in codes])
    assert len(complete) + len(dropped) == 178
    return complete, dropped, dr, trades


def main():
    groups, excluded, dr, trades = prepare()
    report = {
        "mechanism": mechanism(list(dr.values())),
        "excluded": excluded,
        "n": sum(map(len, groups)),
        "days": len(groups),
        "all_issues": dict(
            Counter(r["status"] for r in read(HERE / "supply.json.gz").values())
        ),
    }
    ds = calendars()["all"]
    picks = {}
    accounts = {}
    rules = {}
    for k in RULES:
        selections = [compare(g, k) for g in groups]
        picks[k] = selections
        rows = [trades[r["code"]] for r in selections]
        acc = run(ds, rows, 15)
        accounts[k] = acc
        z = infer(selections, [d for d in ds if d <= "2026-10-15"])
        z["account"] = acc["summary"]
        rules[k] = z
    mx = 0
    for j, k in enumerate(sorted(RULES, key=lambda key: rules[key]["p"])):
        mx = max(mx, min(1.0, rules[k]["p"] * (len(RULES) - j)))
        rules[k]["holm"] = mx
        rules[k]["watch"] = screen(rules[k])
    report["overlap"] = {
        k: {
            h: sum(
                u["code"] == v["code"] for u, v in zip(picks[k], picks[h], strict=True)
            )
            for h in RULES
        }
        for k in RULES
    }
    report["rules"] = rules
    (HERE / "results.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )
    pd.DataFrame([r | {"rule": k} for k in RULES for r in picks[k]]).to_csv(
        HERE / "picks.csv", index=False
    )
    write(HERE / "accounts.json.gz", accounts)
    print(report["all_issues"], report["n"], report["days"])
    for k, z in rules.items():
        print(
            k,
            z["avg"]["net"],
            z["siblings"]["mean"],
            z["size"]["mean"],
            z["holm"],
            z["watch"],
        )


if __name__ == "__main__":
    main()
