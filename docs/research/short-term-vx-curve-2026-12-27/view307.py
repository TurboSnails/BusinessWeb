"""Small offline projection of the six rules and their worst five-day paths."""

import json

from run307 import ROOT, read


def render():
    stats = json.loads((ROOT / "results.json").read_text())
    audit = json.loads((ROOT / "audit.json").read_text())["rules"]
    bars = read("funds")
    signal = read("events")
    curve = read("curve")
    books = read("books")
    data = {}
    for k, z in stats.items():
        r = next(x for x in signal[k] if x["buy"] == z["date"])
        i = r["i"]
        sym = "SVXY" if k[0] == "S" else "VIXY"
        p = bars[sym]["ohlcv"]
        points = [
            p[curve[j]["date"]][3] * 0.999 / (p[z["date"]][0] * 1.001) - 1
            for j in range(i + 1, i + 6)
        ]
        assert abs(z["worst"] - points[-1]) < 1e-10
        data[k] = {
            v: z[v]
            for v in [
                "n",
                "trades",
                "gross",
                "net",
                "win",
                "gain",
                "dd",
                "worst",
                "diff",
                "date",
                "median",
            ]
        }
        data[k].update(
            **audit[k],
            sym=sym,
            filled=i in dict(books[k]["orders"]),
            early=z["early"]["net"],
            late=z["late"]["net"],
            signal=curve[i],
            path=points,
            end=r["sell"],
        )
    (ROOT / "viewer.html").write_text(
        (ROOT / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )


if __name__ == "__main__":
    render()
