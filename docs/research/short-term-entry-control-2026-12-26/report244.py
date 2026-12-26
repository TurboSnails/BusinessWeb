"""Generate tables from the audit outputs without retyping counts or rates."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = json.loads((ROOT / "results.json").read_text())
TIMING = json.loads((ROOT / "timing.json").read_text())
NAMES = dict(
    zip(
        DATA["quota"],
        ["G 走强", "G 收复", "E 走强", "E 收复", "U 走强", "U 收复"],
        strict=True,
    )
)


def table(head, rows):
    return "\n".join(
        [
            "|" + head + "|",
            "|---|" + "---:|" * head.count("|"),
            *["|" + "|".join(row) + "|" for row in rows],
        ]
    )


def percent(x):
    return f"{x * 100:.3f}"


def amount(x):
    return f"{x:,.0f}"


def band(x, fmt):
    lo, _, hi = x["interval"]
    return fmt(lo) + " 至 " + fmt(hi)


def render():
    a, b, c, d, e = [], [], [], [], []
    for k, name in NAMES.items():
        x = DATA["quota"][k]
        a.append(
            [
                name,
                f"{x['choice']} / {x['n_days']}",
                *[
                    percent(x[f])
                    for f in ("all", "selected", "random", "quota", "mean")
                ],
                f"{x['t_hac']:.2f}",
                f"{x['p_boot']:.4f}",
            ]
        )
        b.append(
            [
                name,
                *[
                    percent(x[f])
                    for f in ("early", "late", "trim", "worst", "double", "later")
                ],
            ]
        )
        t = TIMING[k]
        c.append(
            [
                name,
                *[
                    percent(t[f])
                    for f in ("rate", "constant", "between", "within", "main", "trim")
                ],
            ]
        )
        m = DATA["money"][k]
        d.append(
            [
                name,
                f"{m['choice_days']} / {m['days']}",
                f"{m['share']:.1%}",
                amount(m["pnl"]["actual"]),
                *[
                    amount(m[f])
                    for f in ("expected", "selection", "sizing", "advantage", "trim")
                ],
            ]
        )
        e.append(
            [
                name,
                band(m["pnl"], amount),
                f"{m['pnl']['at_least']:.1%}",
                percent(m["dd"]["actual"]),
                band(m["dd"], percent),
                f"{m['dd']['at_least']:.1%}",
            ]
        )
    text = (ROOT / "report.template").read_text()
    for tag, head, rows in [
        (
            "orders",
            "规则|有选择 / 原信号日|全买 %|筛选 %|随机 %|买入数量贡献|同日选股贡献|t|单侧 p",
            a,
        ),
        (
            "stress",
            "规则|2022 年前|2022 年起|去最好十日|不利成交|滑点翻倍|再晚五分钟",
            b,
        ),
        (
            "timing",
            "规则|日均参与率 %|固定少买|年份与数量组间|组内日期|同日选股|组内去十日",
            c,
        ),
        (
            "money",
            "规则|可换股 / 成交日|可换股金额占比|账户净利|随机期望|选股|金额分配|合计差额|去最好十日差额",
            d,
        ),
        (
            "risk",
            "规则|随机盈利中间 95%（元）|随机盈利至少相同|原最大回撤 %|随机回撤中间 95%|随机回撤不更深",
            e,
        ),
    ]:
        assert text.count("@" + tag + "@") == 1
        text = text.replace("@" + tag + "@", table(head, rows))
    return text


if __name__ == "__main__":
    (ROOT / "RESULTS.md").write_text(render())
