"""Keep diagnostics distinct from the eight returns, with no hypothetical reinvestment."""

import json
import sys

import pandas as pd
from study342 import HERE, TESTS, base, csv, lib

sys.path.insert(0, str(HERE.parent / "short-term-production-2026-12-28"))
from bridge339 import attribute


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"id": str, "code": str, "peer_code": str},
        float_precision="round_trip",
    )


def slices(x):
    return {
        "first": x[x.firstDirection],
        "fresh": x[x.since.isna() | (x.since > 20)],
        "non15": x[~x.day.str.startswith("2015")],
        "paired": x.dropna(subset=["peer_code"]),
    }


def describe(x):
    d = x.groupby("day").mean(numeric_only=True)
    return dict(
        n=len(x),
        days=len(d),
        firms=x.code.nunique(),
        **{
            f: base.avg(d[f].dropna())
            for f in [
                "before",
                "ret",
                "overnight",
                "gross",
                "net",
                "industry",
                "tape",
                "style",
                "peer_before",
                "peer_ret",
                "peer_net",
                "peer_gross",
                "both",
                "edge",
            ]
        },
    )


def group(x, book):
    y = x.dropna(subset=base.REFS)
    paired = slices(y)["paired"]
    pnls = book.merge(
        x[["code", "buy", "day"]], on=["code", "buy"], validate="one_to_one"
    )
    assert len(book) == len(pnls)
    pnl = pnls.groupby(pnls.day.str[:4]).pnl.sum()
    value = y.groupby("day").net.mean().sort_values()
    return {
        "scenarios": {mode: describe(v) for mode, v in {"all": y, **slices(y)}.items()},
        "drop10": base.avg(value.iloc[:-10]),
        "uniquePairs": len(paired.drop_duplicates(["peer_code", "day"])),
        "yearPnl": pnl.to_dict(),
        "bestYear": pnl.idxmax(),
        "withoutYear": pnl.sum() - pnl.max(),
        "withoutTen": book.pnl.sum() - book.pnl.nlargest(10).sum(),
    }


def main():
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    e = read("events").sort_values(["day", "code"])
    e["firstDirection"] = ~e.duplicated(["code", "kind"])
    e["both"] = e.net - e.peer_net
    e["edge"] = e.net - e.peer_gross
    orders, curves = map(read, ["orders", "curves"])
    study = json.loads((HERE / "results.json").read_text())["tests"]
    op, ref = [lib.l182.matrix(m, k) for k in ["open", "ref_close"]]
    out = {}
    parts = []
    for k in TESTS:
        x = e[e[k]]
        b = orders[orders.rule == k]
        bridge, fills = attribute(
            m, x, b, curves[curves.rule == k], study[k]["account"], op, ref
        )
        parts.append(fills.assign(rule=k))
        out[k] = group(x, b)
        out[k]["flow"] = bridge
        z = out[k]["scenarios"]
        assert abs(z["all"]["net"] - study[k]["net"]) < 1e-10
        print(k, z["paired"]["n"], z["paired"]["both"], bridge["end"])
    csv(pd.concat(parts, ignore_index=True), "fills")
    (HERE / "explain.json").write_text(
        json.dumps(out, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
