from collections import Counter

import numpy as np

from exit283 import HERE, RULES, m


def total(t):
    return sum(x["pnl"] for x in t)


def summary(z, idx):
    t = [x for y in z for x in y["trades"]]
    s = [x for x in t if "sell" in x]
    day = Counter()
    for x in s:
        day[x["day"]] += x["pnl"]
    by_month = np.array([total(y["trades"]) for y in z], float)
    mu = by_month.mean()
    v = by_month - mu
    n = len(v)
    a = v @ v + 2 * sum((1 - h / 4) * (v[h:] @ v[:-h]) for h in range(1, 4))
    nav = np.r_[0, by_month.cumsum()]
    p = (1 + np.count_nonzero(v[idx].mean(1) >= mu)) / 20000
    tests = {
        "drop": total(s) - sum(sorted(day.values())[-10:]),
        "double": sum(total(y["double"]) for y in z),
        "late": sum(total(y["late"]) for y in z),
        "pre": total(x for x in s if x["day"] < "2021"),
        "post": total(x for x in s if x["day"] >= "2021"),
        "new": total(x for x in s if x["day"] >= m.CHANGE),
        "sh": total(x for x in s if x["code"].startswith("11")),
        "sz": total(x for x in s if not x["code"].startswith("11")),
        "peer": float(np.mean([x["diff"] for x in s if "diff" in x])),
    }
    return {
        "n": len(t),
        "sold": len(s),
        "days": len(day),
        "active": sum(bool(y["trades"]) for y in z),
        "codes": len({x["code"] for x in s}),
        "top": Counter(x["code"] for x in s).most_common(1)[0],
        "blocked": sum(x["action"] != "rebuy" for x in s),
        "stale": sum(x["stale"] for x in s),
        "share": max(x["share"] for x in s),
        "matched": sum("diff" in x for x in s),
        "total": total(s),
        "annual": float(mu * 12 / 1e6),
        "dd": float(min(nav - np.maximum.accumulate(nav))),
        "t": float(mu * n / np.sqrt(a)),
        "p": p,
        "stress": tests,
        "years": {
            y: total(x for x in s if x["day"].startswith(str(y)))
            for y in range(2018, 2024)
        },
        "new_n": sum(x["day"] >= m.CHANGE for x in s),
        "new_days": len({x["day"] for x in s if x["day"] >= m.CHANGE}),
        "win": sum(x["pnl"] > 0 for x in s),
    }


def main():
    data = m.read(HERE / "events.json.gz")
    assert all(len(z) == 68 for z in data.values())
    idx = (
        (np.random.default_rng(283).integers(68, size=(19999, 17, 1)) + np.arange(4))
        % 68
    ).reshape(19999, 68)
    res = {k: summary(data[k], idx) for k in RULES}
    p = 0.0
    for i, key in enumerate(sorted(res, key=lambda k: res[k]["p"])):
        r = res[key]
        p = min(1.0, max(p, r["p"] * (6 - i)))
        r["holm"] = p
        r["observe"] = (
            r["days"] >= 100
            and r["active"] >= 30
            and r["sold"] >= r["n"] * 0.9
            and not r["stale"]
            and r["annual"] >= 0.005
            and r["t"] >= 3
            and p <= 0.05
            and min(r["stress"].values()) > 0
        )
        print(
            key,
            r["active"],
            round(r["t"], 3),
            r["p"],
            p,
            r["observe"],
            [round(x) for x in r["stress"].values()],
            r["new_n"],
        )
    m.write(HERE / "results.json", res)


if __name__ == "__main__":
    main()
