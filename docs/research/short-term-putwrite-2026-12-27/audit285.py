"""Reconstruct each sale from raw rows using decimal prices. No strategy engine imports."""

import csv
import itertools
from collections import Counter
from decimal import Decimal as D
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from extract285 import dump, get, read


def raw(day):
    digits = day.replace("-", "")
    with ZipFile(get(digits[:6])) as z:
        (path,) = [x for x in z.namelist() if Path(x).name == digits + "_1.csv"]
        return {
            r[0].strip(): r
            for r in csv.reader(z.read(path).decode("gb18030").splitlines())
            if r and r[0].strip()
        }


def main():
    chains = read("chains.json.gz")
    trades = read("trades.json.gz")
    results = read("results.json")
    records = {(x["ym"], rule): x for rule, rows in trades.items() for x in rows}
    counts = Counter()
    out = {k: [] for k in trades}
    for ym, b in chains.items():
        if ym == "2001":
            continue
        ds = list(b)
        days = [raw(d) for d in ds]
        for k, f in [("IO", "IF"), ("HO", "IH"), ("MO", "IM")]:
            if ym < {"IO": "2002", "MO": "2208", "HO": "2301"}[k]:
                continue
            f += ym
            last = days[-1]
            S = D(last[f][9])
            for key in last:
                if key.startswith(k + ym + "-"):
                    strike = D(key.split("-")[-1])
                    assert D(last[key][9]) == max(
                        0, (S - strike) if "-C-" in key else (strike - S)
                    )
                    counts["settlements"] += 1
            for older, later in itertools.pairwise(days):
                for key in later:
                    if (key.startswith(k + ym + "-") or key == f) and key in older:
                        assert D(later[key][10]) == D(older[key][9])
                        counts["links"] += 1
            for j, h in [(0, "W"), (4, "Z")]:
                rule = k + h
                x = records.pop((ym, rule))
                old, enter = days[j : j + 2]
                ref = D(old[f][9])
                strikes = sorted(
                    int(key[9:]) for key in old if key.startswith(k + ym + "-P-")
                )
                K = min(strikes, key=lambda s: abs(s - ref))
                key = k + ym + "-P-" + str(K)
                assert (
                    key == x["id"]
                    and x["signal"] == ds[j]
                    and x["day"] == ds[j + 1]
                    and x["expiry"] == ds[-1]
                )
                assert int(old[key][4]) > 0 and int(old[key][6]) > 0
                call = key.replace("-P-", "-C-")
                final = D(last[call][9]) - D(last[key][9]) + K
                assert final == S
                p = enter[key]
                g = enter[f]
                credit = D(p[1]) * 100 - 40
                paid = max(D(0), K - S) * 100
                pnl = credit - paid - 30 - 4 * int(paid > 0)
                assert (
                    pnl == int(pnl)
                    and credit == x["main"]["credit"]
                    and paid == x["main"]["paid"]
                )
                net = pnl / (100 * K)
                change = (S - D(g[1])) / K
                check = [net, net + D(old[key][13]) * change, net - change / 2]
                assert np.max(np.abs(np.array(check, float) - x["main"]["r"])) < 1e-12
                avg = D(p[5]) * 100 / int(p[4])
                favg = D(g[5]) * 10000 / int(g[4]) / (200 if k == "MO" else 300)
                for row, px in [(g, favg), (p, avg)]:
                    assert D(row[3]) - D(".01") <= px <= D(row[2]) + D(".01")
                # Unclipped volume averages, continuous price before explicit slippage.
                avg_net = net + (avg - D(p[1])) / K
                avg_f = (S - favg) / K
                av = [avg_net, avg_net + D(old[key][13]) * avg_f, avg_net - avg_f / 2]
                counts["trades"] += 1
                out[rule].append(
                    {
                        "ym": ym,
                        "pnl": int(pnl),
                        "K": K,
                        "op": float(p[1]),
                        "avg": float(avg),
                        "future_avg": float(favg),
                        "unclipped": list(map(float, av)),
                        "credit": int(credit),
                        "paid": int(paid),
                    }
                )
    assert not records
    table = {}
    for k, t in out.items():
        g = np.array([x["pnl"] for x in t])
        assert sum(g) == results[k]["net"]
        meanK = np.mean([x["K"] for x in t])
        meanC = np.mean([x["credit"] for x in t])
        table[k] = {
            "pos": int(g[g > 0].sum()),
            "neg": int(g[g < 0].sum()),
            "ex_jul": int(sum(x["pnl"] for x in t if x["ym"] != "2607")),
            "ex_worst": int(g.sum() - min(g)),
            "common": int(sum(x["pnl"] for x in t if x["ym"] >= "2301")),
            "shock": float(g.sum() + meanC - 34 - 10 * meanK),
            "unclipped": (
                np.mean([x["unclipped"] for x in t], axis=0) * 10000
            ).tolist(),
        }
        print(k, table[k])
    print(counts)
    dump("audit.json.gz", out)
    dump("checks.json", {"counts": dict(counts), "table": table})


if __name__ == "__main__":
    main()
