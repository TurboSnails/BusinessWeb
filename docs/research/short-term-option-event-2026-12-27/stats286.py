"""Effects in basis points on the pre-entry futures settlement."""

from collections import Counter
from datetime import date

import numpy as np

from events286 import RULES, SCENARIOS, read, write


def month(d):
    return (int(d[:4]) - 2019) * 12 + int(d[5:7]) - 1


def effect(t, others, name="main"):
    y = [u[name]["net"] * 1e4 for u in t]
    diff = [
        (u[name]["net"] - np.mean([others[k][name]["gross"] for k in u["controls"]]))
        * 1e4
        for u in t
        if u["controls"]
    ]
    return y, diff


def calc(t, others):
    matched = [u for u in t if u["controls"]]
    controls = [others[k] for u in matched for k in u["controls"]]

    def arm(z, field):
        indices = np.array([month(x["B"]) for x in z])
        v = np.array([x["main"][field] for x in z]) * 1e4
        return v.mean(), np.bincount(
            indices, weights=(v - v.mean()) / len(z), minlength=95
        )

    a, A = arm(t, "net")
    b, B = arm(matched, "net")
    c, C = arm(controls, "gross")
    mu = np.array([a, b - c])
    used = [month(x["B"]) for x in t + controls]
    lo = min(used)
    hi = max(used)
    z = np.column_stack((A, B - C))[lo : hi + 1]
    assert np.allclose(z.sum(0), 0)
    var = (z * z).sum(0) + 2 * sum(
        (1 - j / 4) * (z[j:] * z[:-j]).sum(0) for j in (1, 2, 3)
    )
    n = len(z)
    pos = np.random.default_rng(286).integers(n, size=(19999, (n + 3) // 4, 1))
    idx = ((pos + np.arange(4)) % n).reshape(19999, -1)[:, :n]
    sample = z[idx].sum(1)
    return {
        "mean": mu.tolist(),
        "t": (mu / np.sqrt(var)).tolist(),
        "p": ((1 + (sample >= mu).sum(0)) / 20000).tolist(),
        "ci": (mu + np.quantile(sample, [0.025, 0.975], axis=0)).T.tolist(),
        "months": n,
    }


def book(t, arr):
    start = 1000000
    history = {t[0]["S"]: start}
    cash = peak = start
    dd = 0
    last = ""
    for x in t:
        assert last < x["B"]
        before = cash
        cash -= sum(g["entry"] for g in x["legs"])
        assert cash >= 0
        for j in range(1, x["h"] + 1):
            fields = arr[x["B"]]["quotes"][j]
            mv = cash + 100 * sum(fields[l][6] for l in (0, 1) if x["legs"][l]["entry"])
            peak = max(peak, mv)
            dd = min(dd, mv / peak - 1)
            day = x["B"] if j == 1 else x["release"]
            history[day] = round(mv, 6)
        cash += sum(g["exit"] for g in x["legs"])
        assert abs((cash - before) - x["net_yuan"]) < 1e-7
        peak = max(peak, cash)
        dd = min(dd, cash / peak - 1)
        history[x["E"]] = round(cash, 6)
        last = x["E"]
    elapsed = (date.fromisoformat(last) - date.fromisoformat(t[0]["S"])).days
    return {
        "pnl": round(cash - start, 6),
        "dd": dd,
        "annual": (cash / start) ** (365.25 / elapsed) - 1,
    }, history


def avg(y):
    return float(np.mean(y)) if y else None


def stats(t, ordinary, skip):
    z = calc(t, ordinary)
    y, diff = effect(t, ordinary)
    assert np.allclose(z["mean"], [avg(y), avg(diff)])
    paired = [x for x in t if x["controls"]]
    z.update(
        n=len(y),
        complete=sum(x["all"] for x in t),
        matched=len(diff),
        win=sum(v > 0 for v in y),
        control_n=len({k for x in t for k in x["controls"]}),
        counts=dict(Counter(r["reason"] for r in skip)),
        excluded_avg=avg(
            [r["sample"]["main"]["net"] * 1e4 for r in skip if "sample" in r]
        ),
    )
    z["stress"] = {
        name: [avg(v) for v in effect(t, ordinary, name)] for name in SCENARIOS[1:]
    }
    for name, cut in [("pre", True), ("post", False)]:
        z["stress"][name] = [
            avg(v) for v in effect([x for x in t if (x["B"] < "2025") == cut], ordinary)
        ]
    z["stress"]["drop"] = [avg(sorted(v)[:-3]) for v in [y, diff]]
    z["legs"] = [round(sum(x["legs"][i]["net"] for x in t), 4) for i in (0, 1)]
    z["mechanism"] = {}
    for k in ("move", "intrinsic", "residual", "gross"):

        def number(x, field=k):
            return 1e4 * (x["main"]["gross"] if field == "gross" else x[field])

        z["mechanism"][k] = [
            avg([number(x) for x in pairs])
            for pairs in [paired, [ordinary[c] for x in paired for c in x["controls"]]]
        ]
    z["gross"] = avg([x["main"]["gross"] * 1e4 for x in t])
    opened = [x for x in t if x["h"] == 2]
    z["timing"] = [
        len(opened),
        avg([x["early"] * 1e4 for x in opened]),
        avg([(x["main"]["gross"] - x["early"]) * 1e4 for x in opened]),
    ]
    z["worst"] = min(y)
    z["best"] = max(y)
    return z


def main():
    data = read("trades.json.gz")
    panel = read("panel.json.gz")["panel"]
    res = {}
    nav = {}
    for key in RULES:
        t = data["events"][key]
        z = stats(t, data["others"], data["excluded"][key])
        z["account"], nav[key] = book(t, panel[key[:2]])
        res[key] = z
    adj = 0
    for i, key in enumerate(sorted(RULES, key=lambda k: max(res[k]["p"]))):
        z = res[key]
        adj = min(1.0, max(adj, (len(RULES) - i) * max(z["p"])))
        z["holm"] = adj
        z["observe"] = (
            z["n"] >= 40
            and z["matched"] >= 0.9 * z["n"]
            and z["complete"] >= 0.95 * z["n"]
            and min(z["mean"]) >= 5
            and min(z["t"]) >= 3
            and adj <= 0.05
            and min(q for s, v in z["stress"].items() if s != "adverse" for q in v) > 0
            and z["account"]["pnl"] > 0
        )
        print(
            key,
            z["n"],
            z["win"],
            np.round(z["mean"], 2),
            np.round(z["t"], 2),
            adj,
            z["account"],
            z["counts"],
        )
    write("results.json", res)
    write("nav.json.gz", nav)


if __name__ == "__main__":
    main()
