"""Aggregate the daily study and attach the two largest wins and losses for A and F."""

import gzip
import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def read(name):
    return pd.read_csv(P / (name + ".csv.gz"), dtype={"code": str, "id": str})


def values(e):
    day = e.groupby("day")[
        [
            "gap",
            "intra",
            "ret",
            "overnight",
            "gross",
            "net",
            "industry",
            "style",
            "tape",
            "late_net",
        ]
    ].mean()
    return dict(
        n=len(e), days=len(day), fill=int(e.status.ne(1).sum()), **day.mean().to_dict()
    )


def main():
    e = read("events").dropna(subset=["industry", "style", "tape"])
    ords = read("orders")
    cross = json.loads(gzip.decompress((P / "cross.json.gz").read_bytes()))
    byid = {r["id"]: r for r in cross}
    tests = json.loads((P / "results.json").read_text())["tests"]
    data = {}
    for k, r in tests.items():
        g = e[e[k]]
        a = ords[ords.rule == k]
        subsets = {
            "全部": g,
            "剔除 2015 年": g[g.day.str[:4] != "2015"],
            "2021 年前": g[g.day < "2021"],
            "2021 年起": g[g.day >= "2021"],
            "前一交易日停牌或无成交": g[g.halt > 0],
            "前一交易日有成交": g[g.halt == 0],
            "监管结果相符": g[g.id.isin([c["id"] for c in cross if c["ok"]])],
        }
        summaries = {name: values(x) for name, x in subsets.items() if len(x)}
        assert abs(summaries["全部"]["net"] - r["net"]) < 1e-12
        data[k] = {
            "stats": summaries,
            "profit": r["account"]["net_profit"],
            "delay": r["delay"]["nav"] - 1e6,
            "count": len(a),
            "holm": r["holm"],
            "trades": [],
        }
        if k not in ["A", "F"]:
            continue
        examples = pd.concat([a.nlargest(2, "pnl"), a.nsmallest(2, "pnl")])
        x = examples.merge(
            read("events")[["code", "buy", "kind", "day", "path", "id"]],
            on=["code", "buy"],
            validate="one_to_one",
        )
        assert len(x) == 4
        for w in x.itertuples():
            c = byid.get(w.id)
            data[k]["trades"].append(
                {
                    "code": w.code,
                    "day": w.day,
                    "kind": w.kind,
                    "buy": w.buy,
                    "sell": w.sell,
                    "profit": w.pnl,
                    "path": w.path,
                    "id": w.id,
                    "csrc": c,
                }
            )
    raw = json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(",", ":"))
    (P / "display.json").write_text(
        json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    )
    (P / "viewer.html").write_text(
        (P / "viewer.tpl").read_text().replace("__DATA__", raw)
    )


if __name__ == "__main__":
    main()
