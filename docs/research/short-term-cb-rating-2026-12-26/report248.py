"""Offline research note and per-notice inspection."""

import json
from collections import Counter

from select248 import HERE, load

# isort: split
from events209 import read

LABEL = {
    "D": "下调",
    "U": "上调",
    "N": "维持",
    "L": "维持且不高于面值",
    "W": "维持且前期偏弱",
}


def p(x):
    return "—" if x is None else f"{100 * x:+.3f}"


def interval(x):
    return "—" if x is None else " 至 ".join(map(p, x))


def stat(x):
    return "—" if x is None else f"{x:.2f}"


def cash(v):
    return f"{v:+,.0f}"


def table(header, body):
    return (
        "|"
        + header
        + "|\n|---|"
        + "---:|" * header.count("|")
        + "\n"
        + "\n".join("|" + "|".join(map(str, row)) + "|" for row in body)
    )


def main():
    data = read(HERE / "results.json")
    accounts = read(HERE / "accounts.json.gz")
    rows = load("selection.csv")
    ready = [x for x in rows if x["status"] == "ok"]
    timing = Counter(x["timing"] for x in ready)
    coverage = load("coverage.csv")
    both = [x for x in coverage if x["report"] and x["result"]]
    earlier = sum(x["first_report"] < x["first_result"] for x in both)
    decisions = Counter(x["kind"] for x in rows)
    status = Counter(x["status"] for x in rows)
    names = "、".join(LABEL[k] for k, r in data.items() if r["watch"]) or "无"
    summary = table(
        "条件|机会 / 天|有成交 %|毛均 %|净均 %|净胜日 %|减 A|减 B|Holm p",
        [
            [
                LABEL[k],
                f"{r['n']} / {r['days']}",
                f"{r['fill'] * 100:.1f}",
                p(r["gross"]),
                p(r["net"]),
                f"{100 * r['win']:.1f}",
                p(r["A"]["diff"]),
                p(r["B"]["diff"]),
                f"{r['holm']:.4f}",
            ]
            for k, r in data.items()
        ],
    )
    compare = table(
        "组别|对照|差值 95% 区间|t|同费|倍费|晚一天|去十日|可核时点|末价估值",
        [
            [
                k,
                g,
                interval(a["ci"]),
                stat(a["t"]),
                *[
                    p(a[x])
                    for x in ["same", "double", "late", "trim", "early", "marked"]
                ],
            ]
            for k, r in data.items()
            for g in "AB"
            for a in [r[g]]
        ],
    )
    split = table(
        "组别|对照|2024 前|2024 起|上海|深圳",
        [
            [k, g, *[p(r[g][x]) for x in ["before", "after", "sh", "sz"]]]
            for k, r in data.items()
            for g in "AB"
        ],
    )
    books = table(
        "组别|买入|净利，元|年化 %|收盘回撤 %|扣占款|去五天|双费|晚一天|可核时点",
        [
            [
                k,
                b["n"],
                cash(b["profit"]),
                p(b["annual"]),
                p(b["dd"]),
                cash(b["after"]),
                cash(b["trim5"]),
                *[
                    cash(r["accounts"][v]["profit"])
                    for v in ["double", "late", "early"]
                ],
            ]
            for k, r in data.items()
            for b in [r["accounts"]["primary"]]
        ],
    )
    annual = table(
        "年度|下调|上调|维持|维持且低价|维持且偏弱",
        [
            [
                y,
                *[
                    p(t["net"]) + " / " + p(t["B"]) if (t := r["years"].get(y)) else "—"
                    for r in data.values()
                ],
            ]
            for y in sorted(set().union(*(r["years"] for r in data.values())))
        ],
    )
    desc = "、".join(f"{key} {status[key]}" for key in sorted(status))
    capacity = read(HERE / "capacity.json")
    volume = table(
        "组别|有双边成交量|中位 %|95 分位 %|最高 %|超过 1%|这些交易净利，元|未退出",
        [
            [
                k,
                v["n"],
                *[p(v[x]) for x in ["median", "p95", "max"]],
                v["large"],
                cash(v["pnl"]),
                v["unresolved"],
            ]
            for k, v in capacity.items()
        ],
    )
    body = f"""# L-248｜可转债跟踪评级出炉后，卖压会消退吗？

观察门槛通过组别为 **{names}**。五项均为探索。已用历史无法验证样本外表现。

[交互图和公告原文](viewer.html) · [研究计划](PLAN.md) · [核对方法](CHECK.md) · [全部候选](selection.csv) · [逐笔结果](events.csv) · [账户](accounts.json.gz) · [统计](results.json)

## 买入时还能赚到多少

[低价券集中抛售的报道](https://www.cnfin.com/zs-lb/detail/20240627/4067400_1.html)与[基金持仓分析](https://finance.sina.com.cn/money/bond/market/2024-07-24/doc-incffsec9465952.shtml)提示，评级变化可能伴随资金调整。降级也可能代表偿付能力真的恶化。上调可能吸引新资金，维持则可能解除部分担忧。只看次日之后的可交易收益，避免把事前已发生的反应算入利润。没有投资者身份和强制出售记录，不能从价格识别具体卖方。

D 下调、U 上调、N 维持，L 和 W 是 N 中两个可重叠的子集。L 前收不高于 100 元，W 过去 20 日涨幅低于当日合格池中位数。按债项等级判断，单独调整主体或展望不算。所有事件在标注日和文件路径日二者较晚者之后，第一交易日尝试开盘买，五个交易日后开盘卖。买不到计零。

{summary}

按入场日先日内等权再跨日等权，净胜日指该日整组交易最终净收益为正。差值均为百分点。A 为同期转股价值最近五券，B 为同交易所按价格、转股价值、原发行规模及 20 日涨幅四项平均秩距离选出的五券，排除同日可识别的评级公告券。基准为事件扣每边 0.15% 后减老券毛收益。转股价值不完全等于风险敞口，老券信用、剩余规模及流动性仍有差异。

## 结果是否依赖时点和集中交易

{compare}

{split}

同费为两边都扣费，倍费只加倍事件成本。晚一天沿用原限价。去十日按各自主差删最高十个日期，末价估值用于退出受阻时替代零回收。可核时点仅留第二来源唯一且开盘前有时间的公告。HAC 20 阶，21 日循环块保留空日，9,999 次。每项先取两个单侧 p 较大者，再对五项 Holm 校正。少于 20 天不推断，计 p=1。区间未经多重校正。破折号表示没有可计算的样本或未推断。

### 各年净均 % / 相对 B 毛收益差，百分点

{annual}

## 真实资金约束下的模拟账户

{books}

2018 年首日至 2026-11-27，各账户单独投入百万元，闲钱不计息。每单预留十万元，前收上浮 5% 限价向下到厘，整十张，发行规模优先再按代码，不加仓且卖款隔日可用。买不到不递补，卖不出最多顺延十日，仍未退出按零回收。涨跌停沿用 [L-209](../short-term-cb-decisions-2026-12-25/PLAN.md)。日线无法落实竞价深度和排队，未计票息。扣占款按实际买款年息 2%，去五天从原利润扣除盈利最高五个入场日，后五列单位为元。分组重叠，利润不可相加。

### 需要多少成交量

{volume}

[逐笔占比](capacity.csv)用订单张数除以对应日总成交张数，买卖取较大值。若只能在开盘成交，所需占比可能更大。此项只衡量成交压力，未据此筛除任何交易。

## 公告覆盖和限制

巨潮标题检索 2018-01-01 至 2026-10-31 命中 2,176 条。初筛 {len(rows):,} 份，判为下调 {decisions["D"]}、上调 {decisions["U"]}、维持 {decisions["N"]}，方向不明 {decisions[""]}。按规则筛选后有 {len(ready):,} 个不同公告事件，状态计数为 {desc}。分类和入池两步分开，方向标签不表示实际成交。

- [机械抽取](extracted.csv)和[复核记录](review.csv)均在看收益之前固定。[抽样名单](sample.csv)按公告标识哈希排序。两期转债同名时以明确的唯一打印代码为准。更名退市券保留历史简称对应。原始数据仅用转债，未使用当前评级替代历史。
- 另以转债和跟踪评级报告关键词做[覆盖检查](coverage.csv)。取得 {sum(bool(r["report"]) for r in coverage):,} 个有报告的公司年度，{len(both):,} 个也有结果公告候选，其中 {earlier} 个报告首日更早。按发行人股票代码分，沪市 943/1,056，深市 280/1,450，其中创业板 20/663。标题口径和同年多只券会影响比较，不能由此认定公告当天是首次公开日。仅报告而无本类公告的公司没有被补选，本研究不代表全部评级变动。
- 入池后东财索引早于预定开盘 {timing["early"]}、偏晚 {timing["late"]}、其余 {len(ready) - timing["early"] - timing["late"]}。索引时间可能重传，不能证明当时可读。

本目录用项目 Python 环境依次运行 select248.py、run248.py、capacity248.py、test_248.py 和 report248.py 可离线重算。取证脚本 fetch248.py、pdf248.py、timing248.py、coverage248.py 使用公开网络源。全文抽取另需 PyMuPDF，运行 classify248.py 后按已存 review.csv 和原件复核。在线内容可能修订，建议保留现有快照。
"""
    (HERE / "TABLES.md").write_text(body)
    make_viewer(data, accounts, rows)


def make_viewer(data, accounts, rows):
    source = {r["id"]: r for r in rows}
    raw = read(HERE / "orders.json.gz")
    items = {}
    for k, r in data.items():
        group = []
        cash_by_id = {v["id"]: v["pnl"] for v in accounts[k]["primary"]["orders"]}
        miss = dict(accounts[k]["primary"]["missed"])
        for x in raw:
            if x["rule"] != k:
                continue
            s = source[x["id"]]
            k0 = x["code"]
            t = x["primary"][k0]
            peers = [sum(x["primary"][u]["gross"] for u in x[g]) / 5 for g in "AB"]
            group.append(
                [
                    s["entry"],
                    k0,
                    s["day"],
                    s["path"],
                    s["old"],
                    s["new"],
                    s["timing"],
                    t.get("buy"),
                    t.get("sell"),
                    t["net"],
                    *peers,
                    cash_by_id.get(s["id"]),
                    miss.get(s["id"]),
                    t.get("end"),
                ]
            )
        items[k] = [r, sorted(group, key=lambda t: (t[0], t[1]))]
    txt = json.dumps(items, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", txt)
    )


if __name__ == "__main__":
    main()
