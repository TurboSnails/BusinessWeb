"""Render signal timing, matched volume comparisons and large trades from local snapshots."""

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
            "meeting": r.survey_start,
            "funds": int(r.funds),
            "revisits": int(r.revisits),
            "publication": r.date,
            "buy": r.buy,
            "sell": r.sell,
            "pnl": r.pnl,
        }
        for r in examples.itertuples()
    ]


def main():
    e = read("events")
    allrows = e.dropna(subset=["industry", "style", "tape"])
    orders = read("orders")
    tests = json.loads((P / "results.json").read_text())["tests"]
    paired = json.loads((P / "results.json").read_text())["paired"]
    data = {}
    for key, r in tests.items():
        g = allrows[allrows[key]]
        a = orders[orders.rule == key]
        slices = {
            "全部": g,
            "仅 2015 年": g[g.day < "2016"],
            "剔除 2015 年": g[g.day >= "2016"],
            "2021 年前": g[g.day < "2021"],
            "2021 年起": g[g.day >= "2021"],
            "有成交": g[g.status.ne(1)],
        }
        stats = {name: values(z) for name, z in slices.items() if len(z)}
        assert abs(stats["全部"]["net"] - r["net"]) < 1e-12
        data[key] = {
            "stats": stats,
            "holm": r["holm"],
            "full": len(a),
            "profit": r["account"]["net_profit"],
            "delay": r["delay"]["nav"] - 1e6,
            "examples": examples(a, e),
            "paired": paired,
        }
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (P / "display.json").write_text(raw + "\n")
    (P / "viewer.html").write_text(
        (P / "viewer.tpl").read_text().replace("__DATA__", raw)
    )


if __name__ == "__main__":
    main()
