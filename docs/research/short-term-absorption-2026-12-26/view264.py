"""Build an offline, fixed-fill cost reconciliation from the saved audit."""

import json

from check264 import HERE, load


def main():
    data = json.loads((HERE / "check.json").read_text())
    rules = json.loads((HERE / "results.json").read_text())["rules"]
    curves = load("curves")
    lines = {}
    for key, stats in rules.items():
        d = curves[curves.rule == key]
        f = data["fills"][key]
        lines[key] = {
            "nav": (d.nav / 10000).round(4).tolist(),
            "day": d.day.tolist(),
            "flow": data["direction"][key],
            "fill": f,
            "dd": stats["account"]["drawdown"],
            "net": stats["net"],
            "gross": stats["gross"],
            "B": stats["B"]["paid"],
        }
        print(key, round(100 * (f["gross"] - f["fee"]) / f["slip"], 1))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("DATA264", json.dumps(lines, allow_nan=False, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
