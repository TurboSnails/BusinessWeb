"""Self-contained diagnostic and trading panels. No external dependencies at runtime."""

import json

from panel241 import HERE, RULES, read, safe


def data():
    m = json.loads((HERE / "mechanism.json").read_text())
    for name, d in json.loads((HERE / "audit.json").read_text())["robustness"].items():
        for edge, x in d.items():
            m[edge][name] = x
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    days = read("events").dropna(subset=["style", "industry", "tape"])
    curves = read("curves")
    rules = {}
    for k in RULES:
        t = tests[k]
        y = (
            days[days["sel_" + k]]
            .groupby("day")[["gross", "net", "late_net", "stress"]]
            .mean()
        )
        z = curves[curves.rule == k]
        path = z.pivot(index="day", columns="delay", values="nav")
        rules[k] = {
            "dates": t["dates"],
            "n": t["matched"],
            "years": y.groupby(y.index.str[:4]).mean().to_dict("index"),
            "means": y.mean().to_dict(),
            "dates_by_year": y.groupby(y.index.str[:4]).size().to_dict(),
            "nav": path.round(2).to_numpy().tolist(),
            "account": [
                {f: t[name][f] for f in ("net_profit", "maxdd", "mean_exposure")}
                for name in ("account", "late_account")
            ],
        }
    return safe({"mech": m, "rules": rules, "cal": path.index.tolist()})


if __name__ == "__main__":
    content = json.dumps(data(), separators=(",", ":"), allow_nan=False)
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", content)
    )
