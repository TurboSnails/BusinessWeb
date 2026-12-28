"""Offline chart data aggregated from each matched pair of execution schedules."""

import json
from pathlib import Path

import pandas as pd
from study344 import tail

P = Path(__file__).resolve().parent


def pack(g):
    return [
        len(g),
        *[
            round(float(n), 6)
            for a in (g.cash, g.futures)
            for n in (a.mean(), a.abs().mean(), tail(a))
        ],
        int(g.alert.sum()),
    ]


def main():
    q = pd.read_csv(P / "orders.csv.gz")
    t = pd.read_csv(P / "timing.csv.gz")
    data = {}
    for k, g in q.groupby("symbol"):
        data[k] = {}

        def add(name, h, key, wait, k=k):
            a = h.assign(
                year=h.day // 10000, futures=h[key], cash=wait, alert=h.flag.notna()
            )
            data[k][name] = {
                "all": pack(a),
                **{str(y): pack(s) for y, s in a.groupby("year")},
            }

        add("开盘报价", g, "net", g.wait)
        clean = g[g.flag.isna()]
        add("排除触及限制的订单", clean, "net", clean.wait)
        add("双倍费用与滑点", g, "double", 2 * g.wait - g.raw)
        add("开盘买 ETF 多付一厘", g, "tick", g.wait + g.tick - g.net)
        add("期指段内不利价", g, "bad", g.wait)
        for tag, h in t[t.symbol == k].groupby("tag"):
            d = h.merge(
                g[["day", "flag", "wait"]].rename(columns={"wait": "initial"}),
                on="day",
                validate="one_to_one",
            )
            label = "09:35" if tag == "minute" else "10:30"
            for key, title in [
                ("open", "同批开盘"),
                ("etf", "只延 ETF"),
                ("fut", "只延期指"),
                ("both", "同步延后"),
            ]:
                add(
                    label + " · " + title,
                    d,
                    key,
                    d.wait if key in ["etf", "both"] else d.initial,
                )
    (P / "viewer.html").write_text(
        (P / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__", json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        )
    )


if __name__ == "__main__":
    main()
