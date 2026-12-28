"""Build the holiday comparison chart and tables."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def num(x, scale=100):
    return f"{scale * x:+.3f}".replace("-", "−")


def main():
    x = json.loads((HERE / "results.json").read_text())
    s = x["stats"]
    z = pd.read_csv(HERE / "years.csv", float_precision="round_trip")
    a = json.loads((HERE / "selection.json").read_text())
    rows = []
    for year, g in z.groupby("year"):
        rows.append(
            {
                "year": int(year),
                **g.drop(columns="year").set_index("holiday").to_dict("index"),
            }
        )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(rows, separators=(",", ":"), allow_nan=False))
    )
    names = {"cny": "春节", "oct": "国庆", "contrast": "春节减国庆"}
    report = (HERE / "report.tpl").read_text()

    def table(key, headers, entries):
        nonlocal report

        def line(items):
            assert len(items) == len(headers.split())
            return "|" + "|".join(map(str, items)) + "|"

        lines = [
            line(headers.split()),
            line(["---"] + ["---:"] * (len(headers.split()) - 1)),
        ]
        lines.extend(line(row) for row in entries)
        assert report.count("__" + key + "__") == 1
        report = report.replace("__" + key + "__", "\n".join(lines))

    def stats(v, fields, scale=100):
        return [num(v[k]["mean"], scale) for k in fields.split()]

    table(
        "steps",
        "假期 行业原差 改行业权重 历史完整 逐股配对 端点全齐 正值年",
        [
            [
                names[k],
                *stats(v, "original reweight unpaired_six six full"),
                v["six"]["positive"],
            ]
            for k, v in s.items()
        ],
    )
    table(
        "balance",
        "假期 涨跌配前 涨跌配后 波动配前 波动配后 活跃配前 活跃配后",
        [
            [
                names[k],
                *stats(
                    s[k],
                    "unpaired_priorRank priorRank unpaired_riskRank riskRank unpaired_turnRank turnRank",
                ),
            ]
            for k in a
        ],
    )
    table(
        "detail",
        "假期 中盘原均 中盘配后 大盘原均 大盘配后 差值变化 随机抽样标准差",
        [
            [
                names[k],
                *[
                    num(v[m])
                    for m in (
                        "midFull",
                        "midUsed",
                        "largeFull",
                        "largeUsed",
                        "change",
                        "randomSD",
                    )
                ],
            ]
            for k, v in a.items()
        ],
    )
    table(
        "timing",
        "假期 节前三日 跨假跳空 复市三日 六日均差 六日中位数 六日区间",
        [
            [
                names[k],
                *stats(v, "before gap post six"),
                num(v["six"]["median"]),
                " 至 ".join(map(num, v["six"]["ci"])),
            ]
            for k, v in s.items()
        ],
    )
    table(
        "vol",
        "假期 节前量比差 复市量比差 复市量比差中位数 中盘量比更高占比 复市量价秩相关 相关为正年份",
        [
            [
                names[k],
                *stats(s[k], "preRatio postRatio postRatioMedian", 1),
                f"{s[k]['postRatioPositive']['mean'] * 100:.1f}%",
                num(s[k]["rho"]["mean"], 1),
                s[k]["rho"]["positive"],
            ]
            for k in a
        ],
    )
    checks = []
    for k, v in s.items():
        q = v["six"]
        omit = [r[k] for r in x["omit"].values()]
        checks.append(
            [
                names[k],
                *[num(q[h]) for h in ("post2014", "post2016", "drop2")],
                num(q["leaveLow"]) + " 至 " + num(q["leaveHigh"]),
                num(min(omit)) + " 至 " + num(max(omit)),
            ]
        )
    table("stress", "假期 2014年起 2016年起 去最佳两年 逐年剔除 逐行业剔除", checks)
    assert "__" not in report
    (HERE / "RESULTS.md").write_text(report)


if __name__ == "__main__":
    main()
