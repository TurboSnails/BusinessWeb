"""Create the diagnostic exhibits and report from frozen orders."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def pct(x):
    return f"{100 * x:+.3f}".replace("-", "−")


def money(x):
    return f"{x:+,.0f}".replace("-", "−")


def main():
    res = json.loads((P / "results.json").read_text())["tests"]
    orders = pd.read_csv(P / "orders.csv.gz", dtype={"code": str, "id": str})
    z = orders[(orders["mode"] == "normal") & orders["rank"].eq(0)].copy()
    z["C"] = z.increment
    z["E"] = z.increment + z.fundPnL
    peak = z.groupby("day").size().idxmax()
    labels = {"C": "持现金", "E": "换 ETF"}
    text = (P / "report.tpl").read_text()
    diag = {
        "peak": peak,
        "count": int(z.day.eq(peak).sum()),
        "price": (z.grossSale - z.due).sum(),
        "fees": z.stockFees.sum(),
        "fund": z.fundPnL.sum(),
    }

    def table(key, header, rows):
        nonlocal text
        names = header.split()
        assert text.count("__" + key + "__") == 1

        def row(a):
            assert len(a) == len(names)
            return "|" + "|".join(map(str, a)) + "|"

        text = text.replace(
            "__" + key + "__",
            "\n".join(
                [row(names), row(["---"] + ["---:"] * (len(names) - 1))]
                + [row(r) for r in rows]
            ),
        )

    amounts = []
    effects = []
    pressure = []
    outliers = []
    for k, r in res.items():
        a = r["cases"]["normal"]["all"]
        label = labels[k]
        low = z.loc[z[k].idxmin()]
        high = z.loc[z[k].idxmax()]
        diag[k] = {
            "exPeak": z.loc[z.day.ne(peak), k].sum(),
            "worst": low[k],
            "best": high[k],
            "peakPnl": z.loc[z.day.eq(peak), k].sum(),
        }
        amounts.append(
            [
                label,
                money(a["pnl"]),
                f"{a['pnl'] / 38500:+.2f}",
                money(a["complete"]),
                money(a["stable"]),
                money(diag[k]["exPeak"]),
                money(r["cases"]["late"]["all"]["pnl"]),
                money(r["cases"]["double"]["all"]["pnl"]),
            ]
        )
        outliers.append(
            [
                label,
                low.code,
                low.day,
                money(low[k]),
                high.code,
                high.day,
                money(high[k]),
            ]
        )
        effects.append(
            [
                label,
                pct(a["direct"]),
                f"{r['direct']['t_hac']:.2f}",
                pct(a["relative"]),
                f"{r['relative']['t_hac']:.2f}",
                f"{r['holm']:.4f}",
            ]
        )
        for metric, tag in [("direct", "对持有"), ("relative", "扣同行")]:
            pressure.append(
                [
                    label + tag,
                    *[
                        pct(r[metric][s])
                        for s in [
                            "pre",
                            "post",
                            "no2015",
                            "drop10",
                            "explore",
                            "validate",
                            "late",
                            "double",
                        ]
                    ],
                ]
            )
    table(
        "amounts",
        "方案 合计 占预算基点 只计已回补 复权因子不变 剔除最密日 晚一天 双成本",
        amounts,
    )
    table("stats", "方案 对持有 t值 扣同行 t值 校正p", effects)
    table(
        "pressure",
        "口径 2021年前 2021年起 去2015 去最佳十天 代码七成 代码三成 晚一天 双成本",
        pressure,
    )
    table("extremes", "方案 最低代码 信号日 增量 最高代码 信号日 增量", outliers)
    annual = {k: r["cases"]["normal"]["annual"] for k, r in res.items()}
    table(
        "annual",
        "年份 信号 卖出数 未回补 持现金 换ETF 持现金占预算基点 换ETF占预算基点",
        [
            [
                year,
                v["n"],
                v["sold"],
                v["pending"],
                money(v["pnl"]),
                money(annual["E"][year]["pnl"]),
                f"{v['pnl'] / 3500:+.2f}",
                f"{annual['E'][year]['pnl'] / 3500:+.2f}",
            ]
            for year, v in annual["C"].items()
        ],
    )
    (P / "diagnostic.json").write_text(json.dumps(diag, indent=2, default=float) + "\n")
    assert "__" not in text
    (P / "RESULTS.md").write_text(text)


if __name__ == "__main__":
    main()
