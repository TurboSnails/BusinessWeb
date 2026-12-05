#!/usr/bin/env python3
"""L-131 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/trend-frontier.json。
只在第二实现一致（replication.json comparison.mismatches 为空）时导出。"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())["comparison"]
assert not rep["mismatches"], rep

P = lambda x: round(x * 100, 2)
S = lambda m: {"cagr": P(m["cagr"]), "mdd": P(m["mdd"]), "sharpe": round(m["sharpe"], 3)}
pp = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x * 100):.2f}"


def gates(c):
    g = c["gates"]
    h = g["R1"]["halves"]
    s6 = g["R6"]["segments"]["2015"]
    rows = [
        ("D1", "D1 最大回撤比持有浅 ≥ 10 个百分点", g["D1"]["pass"], f"浅 {pp(g['D1']['diff'])}"),
        ("D2", "D2 年化不低于持有 − 1 个百分点", g["D2"]["pass"], f"差 {pp(g['D2']['diff'])}"),
        ("D3", "D3 年化胜过同平均仓位恒定持有", g["D3"]["pass"], f"差 {pp(g['D3']['diff'])}"),
        ("R1", "R1 前后两半都少跌、年化不差 2 个百分点以上", g["R1"]["pass"],
         f"前半 {pp(h[0]['mddDiff'])} / {pp(h[0]['cagrDiff'])}；后半 {pp(h[1]['mddDiff'])} / {pp(h[1]['cagrDiff'])}"),
        ("R2", "R2 信号晚一个月仍满足 D1、D2", g["R2"]["pass"], f"回撤 {pp(g['R2']['mddDiff'])}、年化 {pp(g['R2']['cagrDiff'])}"),
        ("R3", "R3 仓位循环平移安慰剂（Holm ≤ 0.10）", g["R3"]["pass"], f"p {g['R3']['p']:.3f}，Holm {g['R3']['holm']:.3f}"),
        ("R4", "R4 去掉少亏最多的一段仍更浅", g["R4"]["pass"],
         f"去掉 {g['R4']['episode'][0]}→{g['R4']['episode'][1]} 后 {pp(g['R4']['diff'])}"),
        ("R5", "R5 成本翻倍仍满足 D1、D2", g["R5"]["pass"], f"回撤 {pp(g['R5']['mddDiff'])}、年化 {pp(g['R5']['cagrDiff'])}"),
        ("R6", "R6 2015 年起仍少跌、年化不差 2 个百分点以上", g["R6"]["pass"], f"回撤 {pp(s6['mddDiff'])}、年化 {pp(s6['cagrDiff'])}"),
    ]
    return [{"id": i, "label": l, "pass": bool(p), "text": t} for i, l, p, t in rows]


def cand(key, label):
    c = res[key]
    return {
        "id": key, "asset": c["asset"], "label": label, "start": c["start"], "end": c["end"], "verdict": c["verdict"],
        "cand": S(c["cand"]), "hold": S(c["hold"]), "const": S(c["const"]), "avgPos": round(c["avgPos"], 3),
        "tradesPerYear": round(c["tradesPerYear"], 1), "gates": gates(c), "mddDiff": P(c["gates"]["D1"]["diff"]), "constDiff": P(c["gates"]["D3"]["diff"]),
        "failed": [g["id"] for g in gates(c) if not g["pass"]],
        "recent": {y: {"cand": S(v["cand"]), "hold": S(v["hold"])} for y, v in c["gates"]["R6"]["segments"].items()},
    }


cx = res["X1to3"]
crypto_rows = [
    {"id": "H", "label": "持有", "btc": S(cx["BTC"]["MA200"]["hold"]), "eth": S(cx["ETH"]["MA200"]["hold"])},
    {"id": "X1", "label": "200 日均线（L-039 规则，收盘执行）", "btc": S(cx["BTC"]["MA200"]["cand"]), "eth": S(cx["ETH"]["MA200"]["cand"])},
    {"id": "X2", "label": "GHM 跨国统一参数（不估计）", "btc": S(cx["BTC"]["DYNCommon"]["cand"]), "eth": S(cx["ETH"]["DYNCommon"]["cand"])},
    {"id": "X3", "label": "多周期合成（5 条均线站上的比例当仓位）", "btc": S(cx["BTC"]["Ensemble"]["cand"]), "eth": S(cx["ETH"]["Ensemble"]["cand"])},
]
x4, x6, x7, x8, x10 = res["X4"], res["X6"], res["X7"]["summary"], res["X8"], res["X10"]
D = lambda m: {"cagr": P(m["cagr"]), "mdd": P(m["mdd"]), "sharpe": round(m["sharpe"], 3)}
other_rows = [
    {"id": "X4", "study": "发散再研究（美股）", "label": "GHM 动态快慢，标普单指数 1973–2026",
     "cand": D(x4["vsHold"]["cand"]), "base": D(x4["vsHold"]["base"]), "baseLabel": "持有标普",
     "note": f"回撤浅 {P(x4['vsHold']['D1']):.1f}，但不如同平均仓位恒定持有，也不如十个月均线（{P(x4['ma10VsHold']['cand']['cagr']):.2f}% / {P(x4['ma10VsHold']['cand']['mdd']):.2f}%）"},
    {"id": "X5", "study": "发散再研究（美股）", "label": "现行 v2.2 × GHM 仓位",
     "cand": D(res["X5"]["cand"]), "base": D(res["X5"]["base"]), "baseLabel": "现行 v2.2",
     "note": "年化少、回撤不变，叠加无益"},
    {"id": "X6", "study": "1872–1934 年确认检验", "label": "GHM 动态快慢，1873–1934 年",
     "cand": D(x6["vsHold"]["cand"]), "base": D(x6["vsHold"]["base"]), "baseLabel": "持有",
     "note": f"十个月均线更好（{P(x6['ma10VsHold']['cand']['cagr']):.2f}% / {P(x6['ma10VsHold']['cand']['mdd']):.2f}%）"},
    {"id": "X9", "study": "档位缓冲带", "label": "两份资金分批换档（一半按上月档位）",
     "cand": D(res["X9"]["cand"]), "base": D(res["X9"]["base"]), "baseLabel": "现行 v2.2",
     "note": "和缓冲带同样降档慢半拍，只是轻一些"},
    {"id": "X10", "study": "按日执行", "label": "标普日度 200 日均线（次日收盘执行）",
     "cand": D(x10["sma200"]), "base": D(x10["ma10m"]), "baseLabel": "月度十个月均线",
     "note": f"回撤更浅、年化略低；开源的低延迟趋势线 LLT 只有 {P(x10['llt60']['cagr']):.2f}% / {P(x10['llt60']['mdd']):.2f}%"},
]
out = {
    "study": "L-131", "date": "2026-12-06", "prereg": res["prereg"], "replicationMaxDiff": rep["maxAbsDiff"],
    "replicationCompared": rep["compared"],
    "candidates": [cand("C1", "C1 BTC · GHM 动态快慢趋势"), cand("C2", "C2 ETH · GHM 动态快慢趋势")],
    "ethBinance": {"cand": S(res["C2binance"]["cand"]), "hold": S(res["C2binance"]["hold"]), "from": "2018-09"},
    "cryptoExplore": crypto_rows,
    "otherExplore": other_rows,
    "countries": {k: {"shallower": v["shallower"], "medMddDiff": P(v["medMddDiff"]), "medCagrDiff": P(v["medCagrDiff"]),
                      "higherCagr": v["higherCagr"]} for k, v in x7.items()},
    "tranche": {"cagrMin": P(x8["singles"]["cagr"]["min"]), "cagrMax": P(x8["singles"]["cagr"]["max"]),
                "mddMin": P(x8["singles"]["mdd"]["min"]), "mddMax": P(x8["singles"]["mdd"]["max"]),
                "t4": D(x8["tranche4"]), "hold": D(x8["hold"])},
    "states": {k: {s: round(v["mean"] * 100, 1) for s, v in res["X11us"][k].items()} for k in res["X11us"]},
    "frontier": [
        {"id": "lab-divergent-trend", "title": "趋势 / 防下跌族发散再研究", "source": "Goulding-Harvey-Mazzoleni 2023 JFE「动量转折点」",
         "idea": "12 个月慢信号 × 1 个月快信号分四种状态，只在两者打架时按历史决定信谁", "tested": "探索 X4、X5：美股上不如十个月均线"},
        {"id": "lab-trend-14", "title": "十个月均线：14 国", "source": "同上，论文表 9 的 11 国样本外", "idea": "跨国统一参数（修正后不动、反弹后八成）",
         "tested": "探索：14 国都少跌；统一参数版年化中位略高于持有，10/14 国更高"},
        {"id": "lab-trend", "title": "1872–1934 年确认检验", "source": "Hurst-Ooi-Pedersen 2017 百年趋势、Zakamulin 155 年均线",
         "idea": "好处集中在大熊市；百年证据是多资产组合，不是单指数", "tested": "探索 X6：少跌 34 个百分点，但十个月均线更好"},
        {"id": "lab-weekly-decision", "title": "每周定档", "source": "Hoffstein-Sibears-Faber「调仓时点运气」",
         "idea": "问题不在按周还是按月，而在哪一天调；分批能消掉这部分运气", "tested": "探索 X8：同一规则只因调仓日不同年化差 2 个百分点"},
        {"id": "lab-late-cycle", "title": "牛市后段月中刹车", "source": "GHM「修正」状态的条件收益",
         "idea": "12 个月仍涨、上月跌之后，平均收益并不差，只是尾部更差", "tested": "描述 X11：1973 年后修正之后年化超额 9.1%，刹车没有平均收益可赚"},
        {"id": "lab-daily-execution", "title": "按日执行", "source": "Zakamulin 均线系列；开源 QuantsPlaybook 低延迟趋势线（广发 2017）",
         "idea": "更快的信号多是噪声；低延迟滤波试图减少滞后", "tested": "探索 X10：日度 200 日均线回撤更浅，LLT 很差"},
        {"id": "lab-tier-buffer", "title": "档位缓冲带", "source": "Hoffstein 等：分批代替缓冲带", "idea": "一半按本月档位、一半按上月",
         "tested": "探索 X9：仍是降档慢半拍，不如现行"},
        {"id": "lab-crypto-l039", "title": "BTC 单币择时", "source": "Liu-Tsyvinski 2021 RFS；Zarattini-Pagani-Barbon 2025 多周期唐奇安合成",
         "idea": "加密动量在日、周频；多个回看期合成", "tested": "确认 C1 / C2 不通过；探索 X3 多周期合成最好看"},
    ],
}
dst = ROOT / "src/features/strategy-lab/data/trend-frontier.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写出", dst)
