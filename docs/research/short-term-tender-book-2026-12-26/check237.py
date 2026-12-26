"""Independent chronological check via exact fractions and profit decomposition."""

import csv
import gzip
import json
from fractions import Fraction as Fr
from statistics import median

from fetch237 import HERE, OLD, read


def rows(p):
    with gzip.open(p, "rt") if p.suffix == ".gz" else p.open() as f:
        return list(csv.DictReader(f))


def main():
    dates = sorted({r["date"] for r in rows(OLD / "curves.csv.gz")})
    reports = {r["id"]: r for r in rows(OLD / "outcomes.csv")}
    terms = {r["id"]: r for r in rows(OLD / "calendar.csv.gz")}
    book = {r["id"]: r for r in read()["records"]}
    event = {r["id"]: r for r in rows(HERE / "forecast_audit.csv")}
    changes = []
    for uid, t in book.items():
        x = event[uid]
        y = terms[uid]
        cal = [d for d in dates if d <= y["expiry"]]
        assert (cal[-1], cal[-6], cal[-7]) == (t["end"], x["day"], x["asof"])
        cap = Fr(y["cap"])

        def cumulative(r, date):
            return sum(
                v["todayShareTotal"] - v["todayWithdrawShare"]
                for v in r["daily"]
                if v["aoDate"] <= date
            )

        early = Fr(cumulative(t, cal[-7]), cap)
        assert abs(float(early) - float(x["early"])) < 1e-10
        assert (
            abs(float(x["actual"]) - min(1, cap / Fr(reports[uid]["tendered_partial"])))
            < 1e-10
        )
        old = []
        adjusted = []
        for k, r in book.items():
            if r["end"] >= cal[-6]:
                continue
            at = dates[dates.index(r["end"]) - 6]
            count = cumulative(r, at)
            recorded = cumulative(r, r["end"])
            old.append((recorded - count) / Fr(terms[k]["cap"]))
            if reports[k]["release"] < cal[-6]:
                recorded = Fr(reports[k]["tendered_partial"])
            adjusted.append((recorded - count) / Fr(terms[k]["cap"]))
        assert len(old) == int(x["n_prior"])
        if len(old) < 3:
            assert x["predicted"] == "" and x["take"] == "False"
            continue
        for version, h in enumerate([old, adjusted]):
            load = max(1, early + median(h))
            q = Fr(1, load)
            flag = bool(y["close"]) and (Fr(y["offer"]) - Fr(y["close"])) * 10 > Fr(
                y["close"]
            ) * (load - 1)
            if not version:
                assert (
                    abs(float(q) - float(x["predicted"])) < 1e-10
                    and str(flag) == x["take"]
                )
            else:
                changes.append(
                    {
                        "id": uid,
                        "corrected_q": float(q),
                        "delta": float(q) - float(x["predicted"]),
                        "changed": str(flag) != x["take"],
                        "eligible": x["eligible"] == "True",
                    }
                )
    with (HERE / "sensitivity.csv").open("w") as f:
        w = csv.DictWriter(f, fieldnames=list(changes[0]))
        w.writeheader()
        w.writerows(changes)
    print(
        "denominator adjustment",
        sum(abs(o["delta"]) > 1e-10 for o in changes),
        max(abs(o["delta"]) for o in changes),
        [o for o in changes if o["changed"]],
    )
    expected = {
        r["id"]
        for r in rows(OLD / "signals.csv.gz")
        if r["eligible"] == "True" and r["group"] == "deadline" and r["id"] in book
    }
    stats = json.loads((HERE / "results.json").read_text())
    cases = []
    for mode, out in stats["scenarios"].items():
        source = [
            v
            for v in rows(OLD / "settled.csv.gz")
            if v["rule"] == "T" and v["scenario"] == mode and v["id"] in expected
        ]
        live = [r for r in source if event[r["id"]]["take"] == "True"]
        assert len(live) == out["selected"] and len(source) == len(expected) == out["n"]
        pnl = sum(
            float(v["market"]) + float(v["tender_cash"]) - float(v["paid"])
            for v in live
        )
        assert abs(1e6 + pnl - out["selected_cash"]) < 1e-7
        assert (
            abs(sum(float(v["net"]) for v in live) / len(source) - out["net"]) < 1e-10
        )
        if mode != "main":
            continue
        for v in source:
            u = v["id"]
            x = event[u]
            ref = float(x["close"])
            offer = float(v["offer"])
            op = float(v["opening"])
            ratio = int(v["accepted"]) / int(v["qty"])
            assert int(v["accepted"]) == min(
                int(v["qty"]), int(v["qty"]) * int(x["cap"]) // int(x["shares"])
            )
            margin = float(x["margin"])
            allocation = (ratio - float(x["predicted"])) * (offer / ref - 0.9)
            exit_effect = (1 - ratio) * (float(v["exit_open"]) / ref - 0.9)
            gap = (1 + margin + allocation + exit_effect) * (ref / op - 1)
            gross = float(v["gross"])
            assert abs(margin + allocation + exit_effect + gap - gross) < 1e-9
            cases.append(
                {
                    "id": u,
                    "code": x["code"],
                    "take": x["take"],
                    "margin": margin,
                    "allocation": allocation,
                    "residual": exit_effect,
                    "entry": gap,
                    "fees": float(v["net"]) - gross,
                    "net": float(v["net"]),
                }
            )
    with (HERE / "attribution.csv").open("w") as f:
        w = csv.DictWriter(f, fieldnames=list(cases[0]))
        w.writeheader()
        w.writerows(cases)
    for taken in ["True", "False"]:
        selection = [c for c in cases if c["take"] == taken]
        print(
            taken,
            {
                k: round(100 * sum(c[k] for c in selection) / len(selection), 4)
                for k in list(cases[0])[3:]
            },
        )


if __name__ == "__main__":
    main()
