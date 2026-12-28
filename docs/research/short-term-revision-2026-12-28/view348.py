"""Render signal timing, actual earnings checks and large trades from local snapshots."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def read(name):
    return pd.read_csv(P / (name + ".csv.gz"), dtype={"id": str, "code": str})


def values(z):
    by = z.groupby("day")[
        [
            "ret",
            "gap",
            "intraday",
            "overnight",
            "gross",
            "net",
            "late_net",
            "industry",
            "style",
            "tape",
        ]
    ].mean()
    stats = {k: float(v) if pd.notna(v) else None for k, v in by.mean().items()}
    return dict(n=len(z), days=len(by), fills=int(z.status.ne(1).sum()), **stats)


def examples(a, events):
    trades = a.merge(events, on=["code", "buy"], validate="one_to_one")
    assert len(trades) == len(a)
    examples = pd.concat(
        [trades.nlargest(2, "pnl"), trades.nsmallest(2, "pnl")]
    ).drop_duplicates("id")
    return [
        {
            "code": r.code,
            "id": r.id,
            "path": r.path,
            "buy": r.buy,
            "sell": r.sell,
            "pnl": r.pnl,
            "old": [r.oldLow, r.oldHigh],
            "new": [r.newLow, r.newHigh],
        }
        for r in examples.itertuples()
    ]


def main():
    e = read("events")
    allrows = e.dropna(subset=["industry", "style", "tape"])
    orders = read("orders")
    tests = json.loads((P / "results.json").read_text())["tests"]
    report = json.loads((P / "earnings.json").read_text())
    data = {}
    for key, r in tests.items():
        g = allrows[allrows[key]]
        a = orders[orders.rule == key]
        slices = {
            "全部": g,
            "2021 年前": g[g.day < "2021"],
            "2021 年起": g[g.day >= "2021"],
            "剔除 2015 年": g[~g.day.str.startswith("2015")],
            "原来预计盈利": g[g.oldLow > 0],
            "原来预计亏损": g[g.oldHigh < 0],
            "修正后预计盈利": g[g.newLow > 0],
            "修正后预计亏损": g[g.newHigh < 0],
            "有成交": g[g.status.ne(1)],
        }
        stats = {name: values(z) for name, z in slices.items() if len(z)}
        assert abs(stats["全部"]["net"] - r["net"]) < 1e-12
        extra = None
        if len(key) > 1:
            other = allrows[allrows[key[0]] & ~allrows[key]]
            if key.endswith("V"):
                other = other[other.prior_valid]
            delta = (
                g.groupby("day").net.mean() - other.groupby("day").net.mean()
            ).dropna()
            extra = {
                "days": len(delta),
                "mean": float(delta.mean()) if len(delta) else None,
            }
        data[key] = {
            "stats": stats,
            "holm": r["holm"],
            "full": len(a),
            "profit": r["account"]["net_profit"],
            "delay": r["delay"]["nav"] - 1e6,
            "examples": examples(a, e),
            "paired": extra,
            "earn": report["up" if key[0] == "U" else "down"],
        }
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (P / "display.json").write_text(raw + "\n")
    (P / "viewer.html").write_text(
        (P / "viewer.tpl").read_text().replace("__DATA__", raw)
    )


if __name__ == "__main__":
    main()
