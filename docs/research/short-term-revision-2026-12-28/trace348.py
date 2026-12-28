"""Freeze deterministic disclosure checks and account attribution. No retuning."""

import gzip
import hashlib
import json

import pandas as pd
from classify348 import HERE


def fmt(v):
    return f"{v:,.2f}".rstrip("0").rstrip(".").replace("-", "−")


def main():
    d = pd.DataFrame(
        json.loads(gzip.decompress((HERE / "corrected.json.gz").read_bytes()))
    )
    d = d[d.kind.isin(["up", "down"])].copy()
    d["sort"] = d.id.map(lambda key: hashlib.sha256(key.encode()).hexdigest())
    sample = (
        d.sort_values("sort").groupby("kind").head(20).sort_values(["kind", "date"])
    )
    assert len(sample) == 40
    events = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str, "code": str})
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    main = orders[orders.rule == "U"].merge(
        events[events.U], on=["code", "buy"], validate="one_to_one", how="left"
    )
    assert main.id.notna().all() and len(main) >= 4
    extremes = pd.concat([main.nlargest(2, "pnl"), main.nsmallest(2, "pnl")])
    lines = [
        "# L-348｜利润区间取证清单",
        "",
        "[回测报告](RESULTS.md) · [抽取规则](classify348.py) · [计算记录](audit.json)",
        "",
        "按公告唯一编号的 SHA-256 升序，上调和下调各取二十份，再按日期列出。下方另列上调账户对盈亏影响最大的正负各两笔。点击证券代码可查看原公告。范围及盈亏分别为万元和元，负数表示亏损。抽样来自可识别文本，包含未进入股票池的公告。",
    ]
    out = []
    for name, rows in [("固定抽样", sample), ("上调账户最大与最小贡献", extremes)]:
        lines += [
            "",
            "## " + name,
            "",
            "|代码|公告日|方向|原区间|新区间|买入|卖出|账户增量|",
            "|---|---|---|---:|---:|---|---|---:|",
        ]
        for r in rows.itertuples():
            direction = "上调" if r.kind == "up" else "下调"
            value = fmt(r.pnl) if hasattr(r, "pnl") else "—"
            lines.append(
                f"|[{r.code}](https://static.cninfo.com.cn/{r.path})|{r.date}|{direction}|{fmt(r.oldLow)} 至 {fmt(r.oldHigh)}|{fmt(r.newLow)} 至 {fmt(r.newHigh)}|{getattr(r, 'buy', '—')}|{getattr(r, 'sell', '—')}|{value}|"
            )
            out.append(
                {
                    "code": r.code,
                    "date": r.date,
                    "id": r.id,
                    "path": r.path,
                    "old": [r.oldLow, r.oldHigh],
                    "new": [r.newLow, r.newHigh],
                    "pnl": getattr(r, "pnl", None),
                }
            )
    data = json.loads((HERE / "contribution.json").read_text())
    lines += [
        "",
        "## 初算后核对的十二份公告",
        "",
        "金额单位为万元。前后两组金额依次对应上一次预告和本次修正。最后一栏只标记入池方向发生变化的信号。",
        "",
        "|代码|问题|初算|核对后|入池变化|",
        "|---|---|---|---|---|",
    ]
    names = {"up": "上调", "down": "下调", "crossZero": "跨零", "overlap": "交叠"}

    def pair(r):
        a, b, c, d, k = r
        return f"{fmt(a)} 至 {fmt(b)} → {fmt(c)} 至 {fmt(d)}（{names[k]}）"

    for e in data["edits"]:
        link = f"[{e['code']}](https://static.cninfo.com.cn/{e['path']})"
        reason = "表格串列" if e["reason"] == "columns" else "漏负号"
        flag = "方向互换" if e["id"] in data["changed"] else "—"
        lines.append(f"|{link}|{reason}|{pair(e['before'])}|{pair(e['after'])}|{flag}|")
    (HERE / "trace.json").write_text(json.dumps(out, indent=2) + "\n")
    (HERE / "CHECK.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
