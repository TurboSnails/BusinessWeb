"""Render the frozen portfolio experiment."""

import json

from cash363 import HERE, read, universe


def table(header, rows):
    def line(items):
        return "| " + " | ".join(str(v) for v in items) + " |"

    return "\n".join(
        [line(header), line(["---"] + ["---:"] * (len(header) - 1)), *map(line, rows)]
    )


def render():
    groups = read("results", HERE)
    md = (HERE / "report.tpl").read_text()
    main, ledger, bridge, stress, stats = [], [], [], [], []
    for period, accounts in groups.items():
        for k, modes in accounts.items():
            label = (
                ("全期 " if period == "all" else "2022 起 ")
                + str(int(k) // 10000)
                + " 万"
            )
            v = modes["open"]
            main.append(
                [
                    label,
                    f"{v['attempts']:.1f}",
                    f"{v['lots']:.3f}",
                    f"{v['zero']:.2%}",
                    f"{v['mean']:+,.2f}",
                    f"{v['q'][1]:+,.2f}",
                    f"{v['loss']:.2%}",
                ]
            )
            ledger.append(
                [
                    label,
                    *[
                        f"{v[m]:,.2f}"
                        for m in ("gross", "attempts", "drag", "mean", "se")
                    ],
                    f"{v['lossFree']:.2%}",
                ]
            )
            bridge.append(
                [
                    label,
                    *[
                        f"{v[m]:,.2f}"
                        for m in (
                            "baseline",
                            "skipped",
                            "reduced",
                            "conditional",
                            "same",
                        )
                    ],
                    f"{v['same'] / v['baseline']:.2%}",
                ]
            )
            stress.append(
                [
                    label,
                    *[
                        f"{modes[m]['mean']:+,.2f}"
                        for m in ("open", "low", "double", "reverse")
                    ],
                    f"{v['q'][0]:+,.2f}",
                    f"{v['q'][2]:+,.2f}",
                ]
            )
            if period == "all":
                stats.append(
                    [
                        label,
                        f"{v['t']:.3f}",
                        f"{v['holm']:.4f}",
                        "、".join(v["failed"]) or "仅观察",
                    ]
                )
    for tag, header, rows in [
        (
            "MAIN",
            "现金档 平均参与 期望签数 全程未中 平均超额 超额中位数 落后现金",
            main,
        ),
        (
            "LEDGER",
            "现金档 现金变动 时间折价 基准收益 平均超额 标准误 现金缩水",
            ledger,
        ),
        (
            "BRIDGE",
            "现金档 原期望 跳过影响 缩量影响 条件期望 模拟均值 原期望保留比例",
            bridge,
        ),
        ("STRESS", "现金档 首开 低价 双倍卖费 倒序 P5 P95", stress),
        ("TEST", "现金档 月度t Holm校正p 未达标项", stats),
    ]:
        md = md.replace("__" + tag + "__", table(header.split(), rows))
    return md


def chart():
    groups = {
        period: {fund: row["open"] for fund, row in amounts.items()}
        for period, amounts in read("results", HERE).items()
    }
    stocks = {
        r["code"]: {k: r[k] for k in ("name", "sub", "pay", "listed", "face", "width")}
        for r in universe()
    }
    data = json.dumps(
        {"groups": groups, "stocks": stocks},
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )
    return (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", data.replace("</", "<\\/"))
    )


if __name__ == "__main__":
    (HERE / "RESULTS.md").write_text(render())
    (HERE / "viewer.html").write_text(chart())
