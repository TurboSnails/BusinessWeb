"""Retain raw calculations alongside price-source diagnostics."""

import json
import sys
from collections import Counter
from datetime import UTC, datetime

import numpy as np

from compare258 import HERE, calc, intervals, load, matched, old, summary
from fetch258 import save

sys.path.insert(0, str(HERE.parent / "short-term-hk-2026-12-25"))
import l165 as hk


def sources():
    y = json.loads(
        (HERE.parent / "qqq-spy-pe-2026-12-16/cross/inputs/2800.HK.json").read_bytes()
    )["chart"]["result"][0]
    q = y["indicators"]["quote"][0]
    yahoo = {
        datetime.fromtimestamp(t, UTC).date().isoformat(): (q["open"][i], q["close"][i])
        for i, t in enumerate(y["timestamp"])
        if (q["volume"][i] or 0) > 0
    }
    east = {}
    for line in hk.load("prices/em-2800-fqt0.json")["klines"]:
        d, o, c, _, _, v, _ = line.split(",")
        if float(v) > 0:
            east[d] = (float(o), float(c))
    return yahoo, east


def vote(data, base):
    x, n = Counter(data).most_common(1)[0]
    return x if n >= 2 and n * 2 > len(data) else base


def reconcile(m, s):
    yahoo, east = sources()
    diffs = []
    versions = {k: [r.copy() for r in m] for k in ["consensus", "sina", "qingming"]}
    for i, row in enumerate(m):
        d = row["day"]
        for j, k in enumerate(["open", "close"]):
            base = row[k]
            votes = {}
            if d not in ("2005-12-13", "2009-04-06"):
                votes["tx"] = base
            if d in s and s[d][-1] > 0:
                votes["sina"] = s[d][j]
            if d in yahoo:
                votes["yahoo"] = yahoo[d][j]
            if d in east:
                votes["east"] = east[d][j]
            valid = {name: round(v, 3) for name, v in votes.items() if v and v > 0}
            revised = vote(valid.values(), base)
            versions["consensus"][i][k] = revised
            versions["sina"][i][k] = valid.get("sina", base)
            if d == "2009-04-06" and k == "close":
                assert valid == {"sina": 15.2, "yahoo": 15.22}
                versions["qingming"][i][k] = valid["yahoo"]
            if len(set(valid.values())) > 1:
                diffs.append(
                    dict(
                        day=d,
                        field=k,
                        base=base,
                        updated=revised,
                        **{
                            name: valid.get(name)
                            for name in ("tx", "sina", "yahoo", "east")
                        },
                    )
                )
    return versions, diffs


def main():
    m, cn, s = load()
    versions, diffs = reconcile(m, s)
    save("sources_diff.csv", diffs)
    later, _ = old(cn)
    draws = np.random.default_rng(258).integers(0, 15, size=(19999, 15))
    result = {}
    for label, x in [("original", m), *versions.items()]:
        early = calc(x)
        if label == "consensus":
            save("reconciled.csv", early)
        result[label] = {}
        for k in "AC":
            subset = [r for r in early if r["rule"] == k]
            pure = [r for r in later if r["rule"] == k and r["cn_open"] == 0]
            a = summary(subset)
            a.update(
                ci=intervals(subset, draws),
                matched=matched(subset, pure),
                first=summary([r for r in subset if r["buy"] < "2008"]),
                last=summary([r for r in subset if r["buy"] >= "2008"]),
            )
            result[label][k] = a
            print(
                label,
                k,
                *[round(a[key] * 100, 5) for key in ("gross", "net", "diff", "drop3")],
                *[round(100 * z, 4) for z in a["ci"]],
                round(a["matched"]["pre_diff"] * 100, 4),
            )
    print("changes", sum(d["base"] != d["updated"] for d in diffs), len(diffs))
    (HERE / "source_check.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
