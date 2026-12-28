"""Build the account comparison from the archived output."""

import json

from fetch365 import FUNDS, HERE

s = json.loads((HERE / "results.json").read_text())["funds"]
reasons = {
    "513100": "不计费用时，跳过平均少赚 0.128%。主检验 t 值 1.21，样本末还有一笔未能卖出。",
    "159941": "主检验过线。但把所有停复牌标题日都排除后，一笔交易超过二十日仍未退出。该压力假设也排除了仅早间停牌的日期，主口径能够退出。",
    "513030": "2025 年前没有提示日。去掉避损最多的十天，跳过平均少赚 0.677%。",
    "513080": "只有 89 个提示日和 24 笔不重叠交易。去掉避损最多的十天，跳过平均少赚 0.127%。",
}
data = {}
for i, (c, name) in enumerate(FUNDS.items()):
    r = s[c]
    assert not r["watch"] and max(abs(x["delta"]) for x in r["phases"]) <= 60
    assert [p["start"] for p in r["phases"]] == [
        p["start"] for p in s["513100"]["phases"]
    ]
    data[c] = {
        "name": name,
        "order": i,
        "reason": reasons[c],
        "mean": r["mean"],
        "n": r["n"],
        "marked": r["marked"],
        "phases": r["phases"],
        "account": r["account"]["returnPct"],
        "trades": r["account"]["n"],
    }
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace(
        "__DATA__",
        json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace(
            "<", r"\u003c"
        ),
    )
)
