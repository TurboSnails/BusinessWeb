"""
export_ui.py — 从本系列 CSV 中读取关键行，生成供前端展示的 JSON。
运行方式（从仓库根目录）：
    research-py/.venv/bin/python -I docs/research/qqq-spy-pe-2026-12-16/export_ui.py

输出：src/features/strategy-lab/data/qqq-spy-pe.json
"""

import csv
import json
import re
import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
OUT_PATH = os.path.join(REPO_ROOT, "src", "features", "strategy-lab", "data", "qqq-spy-pe.json")


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def read_csv(path):
    """读 CSV，自动去除 CRLF，返回 list[dict]。"""
    with open(path, "r", encoding="utf-8", newline="") as f:
        content = f.read().replace("\r\n", "\n").replace("\r", "\n")
    reader = csv.DictReader(content.splitlines())
    return list(reader)


def pct(val, decimals=2):
    """小数 → 百分比，保留 decimals 位小数。"""
    v = round(float(val) * 100, decimals)
    assert math.isfinite(v), f"非有限数: {val!r}"
    return v


def neg_pct(val, decimals=2):
    """MDD：确保为负数百分比。"""
    v = pct(val, decimals)
    assert v <= 0, f"MDD 应为负数，实际: {v}"
    return v


def find_row(rows, **kwargs):
    """按字段精确匹配，返回首个匹配行；找不到抛异常。"""
    for r in rows:
        if all(r.get(k) == v for k, v in kwargs.items()):
            return r
    raise KeyError(f"找不到行：{kwargs}")


# ---------------------------------------------------------------------------
# Part 1 — 主检验：QQQ vs SPY PE 差是否预警大盘高估？
# ---------------------------------------------------------------------------

def build_main():
    rows = read_csv(os.path.join(SCRIPT_DIR, "strategies.csv"))
    fwd = read_csv(os.path.join(SCRIPT_DIR, "forward.csv"))

    def st(period, strategy):
        return find_row(rows, period=period, signal="gap", strategy=strategy)

    # 规则本身（timing 减仓、rotation 轮动），不是事后平均仓位的 static_* 对照
    LAB = {"spy_hold": "SPY 买持（基准）", "timing": "PE 差高位时一半 SPY、一半短债", "rotation": "高位全 SPY、低位全 QQQ、中间各半", "balanced": "SPY / QQQ 各半不动（对照）"}
    part_rows = []
    for period, plabel in (("all", "全期"), ("from2017", "2017 起")):
        for k in ("spy_hold", "timing", "rotation", "balanced"):
            r = st(period, k)
            part_rows.append({"label": LAB[k], "period": plabel, "cagr": pct(r["cagr"]), "mdd": neg_pct(r["mdd"])})

    # 前瞻：12 个月用累计收益（REPRODUCE.md），高位减其余
    hm = find_row(fwd, period="all", horizon="12", signal="gap", group="high_minus_nonhigh")
    hm17 = find_row(fwd, period="from2017", horizon="12", signal="gap", group="high_minus_nonhigh")
    timing_all, hold_all = st("all", "timing"), st("all", "spy_hold")
    rot_all, bal_all = st("all", "rotation"), st("all", "balanced")
    assert float(timing_all["cagr"]) < float(hold_all["cagr"])

    return {
        "key": "main",
        "title": "QQQ 比 SPY 贵得多时，大盘是不是高估了",
        "question": "纳斯达克 100 与标普 500 的市盈率差处在过去十年的高位（前 20%）时，之后 12 个月 SPY 是否更差、更容易亏？",
        "rule": "两种用法：减仓（差值高位时一半 SPY、一半短债，其余满仓 SPY）；轮动（高位全 SPY、低位全 QQQ、中间各半）。信号形成后隔一个月成交。",
        "verdict": "不通过",
        "pass": False,
        "takeaway": (
            f"高位之后 12 个月，SPY 的平均回报反而比其余月份高 {pct(hm['spy_ann']):.2f} 个百分点（95% 区间 {pct(hm['spy_ann_lo']):.2f} 至 {pct(hm['spy_ann_hi']):.2f}），"
            f"2017 年起变成 {pct(hm17['spy_ann']):.2f}，都分不出是不是运气。减仓年化 {pct(timing_all['cagr']):.2f}%，不如一直持有 SPY 的 {pct(hold_all['cagr']):.2f}%；"
            f"轮动 {pct(rot_all['cagr']):.2f}% 看着高，但两只各半不动也有 {pct(bal_all['cagr']):.2f}%，多出来的是拿了 QQQ，不是信号的功劳。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# Part 2 — 双因子：SPY PE 与 QQQ-SPY PE 差同时高位
# ---------------------------------------------------------------------------

def build_dual():
    rows = read_csv(os.path.join(SCRIPT_DIR, "dual", "strategies.csv"))

    def st(period, strategy):
        return find_row(rows, scenario="main", period=period, strategy=strategy)

    LAB = {"buy_hold": "SPY 买持（基准）", "dual": "两项都高位时一半 SPY、一半短债", "gap_only": "只看 PE 差", "spy_only": "只看标普自身 PE"}
    part_rows = []
    for period, plabel in (("all", "全期"), ("from2017", "2017 起")):
        for k in ("buy_hold", "dual", "gap_only", "spy_only"):
            r = st(period, k)
            part_rows.append({"label": LAB[k], "period": plabel, "cagr": pct(r["cagr"]), "mdd": neg_pct(r["mdd"])})
    d_all, b_all, d17, b17 = st("all", "dual"), st("all", "buy_hold"), st("from2017", "dual"), st("from2017", "buy_hold")
    assert float(d_all["cagr"]) < float(b_all["cagr"]) and float(d17["cagr"]) < float(b17["cagr"])
    assert st("pre2017", "dual")["avg_spy"].startswith("1.0")  # 2017 年以前一次都没触发

    return {
        "key": "dual",
        "title": "标普自己也贵、又比纳指便宜得少：双高才减仓",
        "question": "标普 500 自身市盈率和两者差值同时处在高位时，是不是更准的危险信号？",
        "rule": "两项都在过去 120 个月的前 20% 时一半 SPY、一半短债，否则满仓 SPY；另测 60 个月和 90% 门槛两种写法，分别报告、不择优。",
        "verdict": "不通过",
        "pass": False,
        "takeaway": (
            f"2017 年以前一次都没触发。全期年化 {pct(d_all['cagr']):.2f}% 对一直持有 {pct(b_all['cagr']):.2f}%，"
            f"2017 年起 {pct(d17['cagr']):.2f}% 对 {pct(b17['cagr']):.2f}%：回撤略浅，但少赚得更多。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# Part 3 — 三因子：双 PE 高位 + 价格跌破 200 日均线
# ---------------------------------------------------------------------------

def build_triple():
    rows = read_csv(os.path.join(SCRIPT_DIR, "triple", "strategies.csv"))

    main_all   = find_row(rows, period="all",      strategy="main")
    trend_all  = find_row(rows, period="all",      strategy="trend_only")
    bh_all     = find_row(rows, period="all",      strategy="buy_hold")
    main_17    = find_row(rows, period="from2017", strategy="main")
    trend_17   = find_row(rows, period="from2017", strategy="trend_only")

    part_rows = [
        {"label": "SPY 买持（基准）",         "period": "全期",    "cagr": pct(bh_all["cagr"]),    "mdd": neg_pct(bh_all["mdd"])},
        {"label": "仅均线减半（无估值条件）",  "period": "全期",    "cagr": pct(trend_all["cagr"]), "mdd": neg_pct(trend_all["mdd"])},
        {"label": "三因子（双 PE + 均线）",    "period": "全期",    "cagr": pct(main_all["cagr"]),  "mdd": neg_pct(main_all["mdd"]),
         "note": "三因子从未触发，等同买持"},
        {"label": "仅均线减半（无估值条件）",  "period": "2017 起", "cagr": pct(trend_17["cagr"]),  "mdd": neg_pct(trend_17["mdd"])},
        {"label": "三因子（双 PE + 均线）",    "period": "2017 起", "cagr": pct(main_17["cagr"]),   "mdd": neg_pct(main_17["mdd"]),
         "note": "2017 起三因子同样从未触发"},
    ]
    assert len(part_rows) >= 2

    return {
        "key": "triple",
        "title": "三因子组合检验",
        "question": "在双 PE 高位的基础上，再叠加 SPY 价格跌破 200 日均线这一条件，能否得到更可靠的减仓信号？",
        "rule": "SPY PE、QQQ-SPY PE 差均 ≥80 分位，且 SPY 收盘价低于 200 日均线，同时满足才减至 50% SPY + 50% 短债。",
        "verdict": "从未触发",
        "pass": False,
        "takeaway": (
            "240 个收益月中三因子从未同时成立：估值高位与价格跌破均线在历史上从未重叠，"
            f"策略等同买持；仅均线规则 CAGR {pct(trend_all['cagr']):.2f}%、最大回撤 {neg_pct(trend_all['mdd']):.2f}%，"
            "回撤有所改善但收益落后。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# Part 4 — 记忆模型：PE 预警后等待均线信号
# ---------------------------------------------------------------------------

def build_memory():
    rows = read_csv(os.path.join(SCRIPT_DIR, "memory", "summary.csv"))

    bh_all  = find_row(rows, period="all",      strategy="buy_hold")
    mem_all = find_row(rows, period="all",      strategy="main_mem_L6")
    bh_17   = find_row(rows, period="from2017", strategy="buy_hold")
    mem_17  = find_row(rows, period="from2017", strategy="main_mem_L6")

    part_rows = [
        {"label": "SPY 买持（基准）",          "period": "全期",    "cagr": pct(bh_all["cagr"]),  "mdd": neg_pct(bh_all["mdd"])},
        {"label": "记忆模型 L=6（双 PE 预警后 6 个月内等均线）", "period": "全期", "cagr": pct(mem_all["cagr"]), "mdd": neg_pct(mem_all["mdd"])},
        {"label": "SPY 买持（基准）",          "period": "2017 起", "cagr": pct(bh_17["cagr"]),   "mdd": neg_pct(bh_17["mdd"])},
        {"label": "记忆模型 L=6",              "period": "2017 起", "cagr": pct(mem_17["cagr"]),   "mdd": neg_pct(mem_17["mdd"])},
    ]
    assert len(part_rows) >= 2

    return {
        "key": "memory",
        "title": "双 PE 预警 + 均线记忆模型",
        "question": "PE 高位预警发出后，在接下来 L 个月内若价格跌破均线才减仓，能否改善三因子无法触发的问题？",
        "rule": "双 PE 高位出现后标记预警，之后 L（=6）个月内价格跌破 200 日均线则减至 50% SPY + 50% 短债，超期作废。",
        "verdict": "不通过",
        "pass": False,
        "takeaway": (
            f"记忆模型确实增加了触发次数，但全期 CAGR {pct(mem_all['cagr']):.2f}% 低于买持 {pct(bh_all['cagr']):.2f}%；"
            "大多数减仓事件净贡献为负，2020 年 3 月底才减仓错过反弹，仅 2022-03 一次贡献正收益。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# Part 5 — 均线研究：SPY 200 日均线单独使用（更长历史 1994-2026）
# ---------------------------------------------------------------------------

def build_ma():
    rows = read_csv(os.path.join(SCRIPT_DIR, "ma", "summary.csv"))

    main_full = find_row(rows, **{"区间": "全期",  "策略": "主策略"})
    bh_full   = find_row(rows, **{"区间": "全期",  "策略": "买入持有"})
    main_17   = find_row(rows, **{"区间": "段3",   "策略": "主策略"})
    bh_17     = find_row(rows, **{"区间": "段3",   "策略": "买入持有"})
    core_main = find_row(rows, **{"区间": "复核前轮", "策略": "主策略"})
    core_bh   = find_row(rows, **{"区间": "复核前轮", "策略": "买入持有"})

    part_rows = [
        {"label": "SPY 买持（基准）",    "period": "全期（1994-2026）",  "cagr": pct(bh_full["CAGR"]),   "mdd": neg_pct(bh_full["MDD"])},
        {"label": "200 日均线减半仓",    "period": "全期（1994-2026）",  "cagr": pct(main_full["CAGR"]),  "mdd": neg_pct(main_full["MDD"])},
        {"label": "SPY 买持（基准）",    "period": "2017 起",             "cagr": pct(bh_17["CAGR"]),     "mdd": neg_pct(bh_17["MDD"])},
        {"label": "200 日均线减半仓",    "period": "2017 起",             "cagr": pct(main_17["CAGR"]),    "mdd": neg_pct(main_17["MDD"])},
        {"label": "SPY 买持（基准）",    "period": "主检验区间（2006-2026）", "cagr": pct(core_bh["CAGR"]),   "mdd": neg_pct(core_bh["MDD"])},
        {"label": "200 日均线减半仓",    "period": "主检验区间（2006-2026）", "cagr": pct(core_main["CAGR"]),  "mdd": neg_pct(core_main["MDD"])},
    ]
    assert len(part_rows) >= 2

    return {
        "key": "ma",
        "title": "SPY 200 日均线单因子（1994-2026）",
        "question": "仅凭 SPY 价格跌破 200 日均线这一条件减仓，能否同时保住收益并降低回撤？",
        "rule": "SPY 月末收盘低于 200 日简单均线时减至 50% SPY + 50% 短债，次月末收盘交易，月末调仓。",
        "verdict": "回撤有改善但收益落后",
        "pass": False,
        "takeaway": (
            f"全期回撤从 {neg_pct(bh_full['MDD']):.2f}% 收窄至 {neg_pct(main_full['MDD']):.2f}%，"
            f"但 CAGR 由 {pct(bh_full['CAGR']):.2f}% 降至 {pct(main_full['CAGR']):.2f}%；"
            "2017 年后牛市延长，均线规则滞后买持明显，48 个参数中仅 5 个全期 CAGR 超过买持。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# Part 6 — 跨市场验证：六只 ETF 均线风控
# ---------------------------------------------------------------------------

def build_cross():
    rows = read_csv(os.path.join(SCRIPT_DIR, "cross", "summary.csv"))

    # 共同期（2013-07~2026-11）SPY 和 QQQ
    spy_bh   = find_row(rows, variant="base", cash="0%", period="2013-07~2026-11", market="SPY", group="BH")
    spy_ma   = find_row(rows, variant="base", cash="0%", period="2013-07~2026-11", market="SPY", group="MA200_cut50")
    qqq_bh   = find_row(rows, variant="base", cash="0%", period="2013-07~2026-11", market="QQQ", group="BH")
    qqq_ma   = find_row(rows, variant="base", cash="0%", period="2013-07~2026-11", market="QQQ", group="MA200_cut50")

    # 全期 SPY（从 1994 年）
    spy_full_bh  = find_row(rows, variant="base", cash="0%", period="FULL", market="SPY", group="BH")
    spy_full_ma  = find_row(rows, variant="base", cash="0%", period="FULL", market="SPY", group="MA200_cut50")

    # cross/summary.csv 的 mdd 以正数表示损失幅度，需取负
    def cross_mdd(val):
        v = -abs(round(float(val) * 100, 2))
        assert v <= 0
        return v

    part_rows = [
        {"label": "SPY 买持（基准）",       "period": "共同期（2013-2026）", "cagr": pct(spy_bh["cagr"]),      "mdd": cross_mdd(spy_bh["mdd"])},
        {"label": "SPY 200 日均线减半仓",   "period": "共同期（2013-2026）", "cagr": pct(spy_ma["cagr"]),      "mdd": cross_mdd(spy_ma["mdd"])},
        {"label": "QQQ 买持（基准）",       "period": "共同期（2013-2026）", "cagr": pct(qqq_bh["cagr"]),      "mdd": cross_mdd(qqq_bh["mdd"])},
        {"label": "QQQ 200 日均线减半仓",   "period": "共同期（2013-2026）", "cagr": pct(qqq_ma["cagr"]),      "mdd": cross_mdd(qqq_ma["mdd"])},
        {"label": "SPY 买持（基准）",        "period": "全期（1994-2026）",  "cagr": pct(spy_full_bh["cagr"]), "mdd": cross_mdd(spy_full_bh["mdd"])},
        {"label": "SPY 200 日均线减半仓",    "period": "全期（1994-2026）",  "cagr": pct(spy_full_ma["cagr"]), "mdd": cross_mdd(spy_full_ma["mdd"])},
    ]
    assert len(part_rows) >= 2

    return {
        "key": "cross",
        "title": "六市场均线风控跨样本验证",
        "question": "把 200 日均线减仓规则推广到 SPY、QQQ、IWM 和三只亚洲 ETF，共同期内能否一致地降低回撤、维持收益？",
        "rule": "月末收盘低于 200 日均线时减至 50% 目标资产 + 50% 现金（零利率假设），次月末成交；六只 ETF 独立测试。",
        "verdict": "不通过",
        "pass": False,
        "takeaway": (
            "共同期（2013-07 至 2026-11）六只 ETF 年化均低于满仓；"
            "仅 SPY、QQQ 相对固定均仓有回撤改善，沪深 300 有收益改善，没有任何一只两项同时更优；"
            "共同期始于 2013 年，错过了 2008 年危机，代表性有限。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# Part 7 — 防守方案：QQQ 专属风险管理（2000-2026）
# ---------------------------------------------------------------------------

def build_defense():
    rows = read_csv(os.path.join(SCRIPT_DIR, "defense", "summary.csv"))

    # 全期
    qqq_full  = find_row(rows, interval="full", variant="base", scheme="QQQ")
    a_full    = find_row(rows, interval="full", variant="base", scheme="A")
    # 共同期（含黄金，2004-12 起）
    qqq_comm  = find_row(rows, interval="common", variant="base", scheme="QQQ")
    a_comm    = find_row(rows, interval="common", variant="base", scheme="A")
    # 250日敏感性全期
    a_sma250  = find_row(rows, interval="full", variant="sma250", scheme="A")

    part_rows = [
        {"label": "QQQ 买持（基准）",          "period": "全期（2000-2026）",  "cagr": pct(qqq_full["CAGR"]),   "mdd": neg_pct(qqq_full["mdd_month"])},
        {"label": "方案 A：均线下 50% QQQ + 50% 短债", "period": "全期（2000-2026）", "cagr": pct(a_full["CAGR"]), "mdd": neg_pct(a_full["mdd_month"])},
        {"label": "方案 A（250 日均线）",       "period": "全期（2000-2026）",  "cagr": pct(a_sma250["CAGR"]),   "mdd": neg_pct(a_sma250["mdd_month"])},
        {"label": "QQQ 买持（基准）",          "period": "共同期（2004-2026）", "cagr": pct(qqq_comm["CAGR"]),   "mdd": neg_pct(qqq_comm["mdd_month"])},
        {"label": "方案 A：均线下 50% QQQ + 50% 短债", "period": "共同期（2004-2026）", "cagr": pct(a_comm["CAGR"]), "mdd": neg_pct(a_comm["mdd_month"])},
    ]
    assert len(part_rows) >= 2

    return {
        "key": "defense",
        "title": "QQQ 均线防守方案（2000-2026）",
        "question": "QQQ 价格跌破 200 日均线时，切换到短债或 SPY，能否在历史极端危机中有效保护净值？",
        "rule": "QQQ 跌破 200 日均线时，月末换成防守组合（A：一半 QQQ 一半短债；B：四分之一 QQQ；C：全短债；D：一半 SPY 一半短债；E：一半黄金一半短债），否则满仓 QQQ。",
        "verdict": "全期有帮助，2004 年起少赚",
        "pass": False,
        "takeaway": (
            f"包含互联网泡沫的全期，方案 A 年化 {pct(a_full['CAGR']):.2f}%、回撤 {neg_pct(a_full['mdd_month']):.2f}%，"
            f"优于 QQQ 买持的 {pct(qqq_full['CAGR']):.2f}%、{neg_pct(qqq_full['mdd_month']):.2f}%；"
            f"但 2004 年后共同期方案 A 年化 {pct(a_comm['CAGR']):.2f}% 落后买持 {pct(qqq_comm['CAGR']):.2f}%，"
            "2004 年以后所有方案年化都低于一直持有 QQQ，回撤也只浅了一点；全期的好处几乎都来自 2000–2003 年互联网泡沫破裂那两段减仓。"
        ),
        "rows": part_rows,
    }


# ---------------------------------------------------------------------------
# 主函数
# ---------------------------------------------------------------------------

def main():
    parts = [
        build_main(),
        build_dual(),
        build_triple(),
        build_memory(),
        build_ma(),
        build_cross(),
        build_defense(),
    ]

    # 断言：每部分至少 2 行，CAGR 有限，MDD ≤ 0
    for p in parts:
        assert len(p["rows"]) >= 2, f"{p['key']} rows < 2"
        for r in p["rows"]:
            assert math.isfinite(r["cagr"]), f"{p['key']} cagr 非有限: {r}"
            assert math.isfinite(r["mdd"]),  f"{p['key']} mdd 非有限: {r}"
            assert r["mdd"] <= 0,            f"{p['key']} mdd 应为负: {r}"

    # 页面统一用「−」表示负数
    for p in parts:
        for k in ("takeaway", "rule", "question"):
            p[k] = re.sub(r"(?<![\w.])-(?=\d)", "−", p[k])

    result = {
        "asOf": "2026-12-16",
        "window": "收益月 2006-12 至 2026-11（主检验 240 个月），均线研究延伸至 1994-03，防守方案延伸至 2000-04",
        "dataCaveat": (
            "PE 来自公开月图代理，非逐期发布的 ETF TTM PE；"
            "2009-06 本序列标普 PE 为 14.00，Multpl 同月为 123.32，两者不可互换；"
            "无法排除历史修订，本研究仅供离线参考。"
        ),
        "parts": parts,
        "overall": (
            "七个子研究均未发现 QQQ/SPY PE 差能可靠预警大盘高估，前瞻收益差值统计不显著；"
            "200 日均线能降低历史回撤但长期收益落后，全期优势依赖互联网泡沫这一极端样本；"
            "这组研究不改仓位规则，只用在综合策略页的「QQQ 风险提醒」卡片里作为背景。"
        ),
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
        f.write("\n")

    size = os.path.getsize(OUT_PATH)
    print(f"已写入 {OUT_PATH}  ({size} 字节 / {size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
