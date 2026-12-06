"""L-137 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/cn-select-frontier.json。
第二实现不一致时拒绝导出。"""
import json

import numpy as np
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not (rep["agree"] and rep["startMonthMatch"]):
    sys.exit("第二实现不一致，拒绝导出")

r2 = lambda x: None if x is None else round(float(x), 2)  # noqa: E731
r3 = lambda x: None if x is None else round(float(x), 3)  # noqa: E731

GATE_LABEL = {
    "O1": "年化比对照多 {t}", "O2": "最大回撤不比对照深超过 3 个百分点", "O3": "夏普不低于对照",
    "R1": "前后两半各自都多赚、回撤差在 6 以内", "R2": "信号晚一个月仍过 O1、O2", "R3": "随机安慰剂（Holm 校正后 p ≤ 0.10）",
    "R4": "去掉最好的一年仍多赚", "R5": "成本翻倍仍过 O1、O2", "R6": "近期段（{r6}）仍多赚、回撤差在 6 以内",
}


def gate_rows(g, o1, r6):
    rows = []
    for k in ("O1", "O2", "O3", "R1", "R2", "R3", "R4", "R5", "R6"):
        x = g[k]
        if k in ("O1", "O2", "O3"):
            txt = f"差 {x['value']:+.2f}"
        elif k == "R1":
            txt = "；".join(f"{'前' if i == 0 else '后'}半 年化差 {h['cagrDiff']:+.2f}、回撤差 {h['mddDiff']:+.2f}" for i, h in enumerate(x["halves"]))
        elif k in ("R2", "R5", "R6"):
            txt = f"年化差 {x['cagrDiff']:+.3f}、回撤差 {x['mddDiff']:+.2f}"
        elif k == "R3":
            txt = f"p {x['pHolm']:.3f}"
        else:
            txt = f"去掉 {x['year']} 年后年化差 {x['cagrDiff']:+.2f}"
        rows.append({"id": k, "label": GATE_LABEL[k].format(t=o1, r6=r6), "pass": bool(x["pass"]), "text": txt})
    return rows


cb, fut, gold = res["cb"]["stats"], res["fut"]["stats"], res["gold"]
cbrow = lambda k, label, kind: {"key": k, "label": label, "kind": kind, "cagr": r2(cb[k]["cagr"]), "mdd": r2(cb[k]["mdd"]), "sharpe": r2(cb[k]["sharpe"]),  # noqa: E731
                                 "from2020": r2(cb[k]["from2020"]), "from2023": r2(cb[k]["from2023"]), "from2025": r2(cb[k]["from2025"])}
furow = lambda k, label, kind: {"key": k, "label": label, "kind": kind, "cagr": r2(fut[k]["cagr"]), "mdd": r2(fut[k]["mdd"]), "sharpe": r2(fut[k]["sharpe"]),  # noqa: E731
                                 "from2015": r2(fut[k]["from2015"]), "from2015Mdd": r2(fut[k]["from2015Mdd"]), "from2020": r2(fut[k]["from2020"]), "from2023": r2(fut[k]["from2023"])}

frontier = [
    {"id": "lab-dead-cat-bounce", "title": "A 股暴跌后反弹回避", "tested": False,
     "note": "没找到专门文献；中国短期是「跌多的会涨回来」（反转），和回避反弹的方向相反。要读个股截面（锁箱前已用、冷却至 2027-02-26），本轮不测。"},
    {"id": "lab-theme-pe-cn", "title": "A 股主线行业 + 估值过滤", "tested": False,
     "note": "站内已有记录：A 股月度行业动量几乎为零；按相关性合并行业的改法需要点时行业数据，且在冷却期内，本轮不测。"},
    {"id": "lab-lowvol-core-cn", "title": "红利低波防守核心", "tested": False,
     "note": "文献与站内记录都指向「低特质波动」比红利低波指数更强；要读个股截面，只能走锁箱批次，建议列入下一批确认。"},
    {"id": "lab-insider-buyback-cn", "title": "高管集体买入与回购", "tested": False,
     "note": "最直接的改进是剔除「每年固定时间买卖」的常规交易者（Cohen-Malloy-Pomorski 2012）；属于同一事件的过滤，冷却至 2027-02-27。"},
    {"id": "lab-divergent-cn-select", "title": "高管买入当择时信号", "tested": False,
     "note": "文献的预测期是 4 个月到 1 年，和 L-076 发现的「买得太早」一致；剔除常规交易的写法在冷却期内，本轮不测。"},
    {"id": "lab-cbond-double-low", "title": "可转债双低", "tested": True,
     "note": "中国期刊研究（郑振龙等 2025）发现「市价低于期权模型价」的转债下月更赚、2018 年后更强 → 本轮确认候选 C1。双低本身的参数变体在冷却期内不做，前推记录不动。"},
    {"id": "lab-cn-cta", "title": "国内商品期货趋势", "tested": True,
     "note": "三篇中国文献支持「贴水品种做多、升水品种做空」的期限结构（carry）溢价，和测过的指数趋势是不同方法 → 本轮确认候选 C2；动量、基差动量等放探索。"},
    {"id": "lab-cn-gold-leg", "title": "人民币组合放黄金", "tested": True,
     "note": "文献说黄金在中国平均不是对冲、只在极端几天避险；静态比例在冷却期内，只测了一格「黄金 10 个月均线开关」（探索）。"},
]

EXPLORE_LABEL = {
    "X1": "转债：模型偏离最低 10 只", "X2": "转债：模型偏离最低 30 只", "X3": "转债：不排除强赎触发线以上的券",
    "X4": "转债：模型偏离与双低排名平均", "DL": "（参照）L-093 双低原样",
    "X6": "商品：12 个月截面动量", "X7": "商品：carry + 动量排名平均", "X8": "商品：基差动量",
    "X9": "商品：carry 加波动管理", "X10": "商品：只做多 carry",
    "X11": "黄金：10 个月均线开关（60/25/15）",
}
explore = []
for k, lab in EXPLORE_LABEL.items():
    e = res["explore"][k]
    explore.append({"key": k, "label": lab, "ref": "中证转债" if k in ("X1", "X2", "X3", "X4", "DL") else "70/30 股债",
                    "cagrDiff": r2(e["cagrDiff"]), "mddDiff": r2(e["mddDiff"]), "sharpeDiff": r2(e["sharpeDiff"])})

x5 = res["cb"]["X5"]
out = {
    "study": "L-137", "date": "2026-12-06", "prereg": "531bbbbe4",
    "verdict": {"C1": res["C1"]["verdict"], "C2": res["C2"]["verdict"]},
    "failed": {"C1": res["C1"]["failed"], "C2": res["C2"]["failed"]},
    "cb": {
        "window": {"start": "2018-01-02", "end": "2026-11-27"},
        "rows": [cbrow("C1", "C1 模型偏离最低 20 只", "进攻型 · 确认"), cbrow("DL", "L-093 双低（参照）", "已判 · 前推中"),
                 cbrow("H", "持有中证转债", "对照")],
        "c1": {k: r2(cb["C1"][k]) for k in ("avgHold", "avgPool", "avgPrice", "avgPremium", "avgDev", "poolMedianDev", "overlapWithDL", "turnover", "firstHalfMdd")},
        "hFirstHalfMdd": r2(cb["H"]["firstHalfMdd"]), "dlFirstHalfMdd": r2(cb["DL"]["firstHalfMdd"]),
        "crash2021": {k: {"ret": r2(v["ret"]), "mdd": r2(v["mdd"])} for k, v in res["cb"]["crash2021"].items()},
        "gates": gate_rows(res["C1"]["gates"], "2 个百分点", "2020 年起"),
        "x5": {"lsMonthly": r2(x5["lsMonthly"]), "lsT": r2(x5["lsT"]), "q1MinusPoolMonthly": r2(x5["q1MinusPoolMonthly"]),
               "q1MinusPoolT": r2(x5["q1MinusPoolT"]), "lsFrom2020": r2(x5["lsMonthlyFrom2020"]), "lsFrom2023": r2(x5["lsMonthlyFrom2023"]),
               "quintileCagr": [r2(v) for v in x5["quintileCagr"]], "months": x5["months"]},
        "years": {k: {y: r2(v) for y, v in res["cb"]["years"][k].items()} for k in ("C1", "DL", "H")},
    },
    "fut": {
        "window": {"start": res["fut"]["startE"], "end": res["fut"]["endE"], "startMonth": res["fut"]["startMonth"]},
        "nVarieties": res["fut"]["nVarieties"],
        "rows": [furow("C2", "C2 70% 沪深 300 + 30% 商品 carry 多空", "进攻型 · 确认"), furow("B", "70% 沪深 300 + 30% 国债", "对照"),
                 furow("K", "70% 沪深 300 + 30% 现金", "另报"), furow("H", "持有沪深 300", "另报")],
        "leg": {k: r2(v) for k, v in res["fut"]["legStats"]["C2"].items() if k in ("cagr", "mdd", "sharpe", "vol", "firstHalf", "secondHalf", "from2015", "from2020", "from2023")},
        "bond": {k: r2(res["fut"]["legStats"]["bond"][k]) for k in ("cagr", "mdd", "from2015")},
        "legCorr": r2(res["fut"]["legCorrWithStocks"]),
        "missingHold": res["fut"]["missingHoldReturns"],
        "r5CagrDiff": r3(res["C2"]["gates"]["R5"]["cagrDiff"]),
        "worst": {k: r2(v) for k, v in res["fut"]["legInWorstStockMonths"].items()},
        "gates": gate_rows(res["C2"]["gates"], "1 个百分点", "2015 年起"),
        "years": {y: {k: r2(v) for k, v in d.items()} for y, d in res["fut"]["years"].items()},
    },
    "gold": {k: {"cagr": r2(gold[k]["cagr"]), "mdd": r2(gold[k]["mdd"]), "sharpe": r2(gold[k]["sharpe"])} for k in ("B", "L103C1", "X11")},
    "goldOnShare": r2(gold["goldOnShare"]),
    "explore": explore,
    "frontier": frontier,
    "replication": {"maxAbsDiff": rep["maxAbsDiff"], "rows": len(rep["rows"])},
}
# 2026-12-06 manager：C1 超出 2026-12 A 股规则 7 名额，只按探索（LEDGER L-137 行）
out["verdict"]["C1"] = "超预算探索（门槛读数不通过）"
# CLARIFY-3：转股价修正后重算（rerun_cp.py / replicate_cp.py）
_rr = HERE / "rerun-cp.json"
if _rr.exists():
    rr = json.loads(_rr.read_text())
    rp = json.loads((HERE / "replication-cp.json").read_text())
    def _row(k, src):
        x = src[k]
        return {"cagr": r2(x["cagr"]), "mdd": r2(x["mdd"]), "sharpe": r2(x["sharpe"]), "from2020": r2(x["from2020"]), "from2023": r2(x["from2023"])}
    out["rerunCp"] = {
        "c1Old": _row("C1", res["cb"]["stats"]), "c1New": _row("C1", rr["stats"]), "dl": _row("DL", rr["stats"]), "h": _row("H", rr["stats"]),
        "avgPoolOld": r2(res["cb"]["stats"]["C1"]["avgPool"]), "avgPoolNew": r2(rr["stats"]["C1"]["avgPool"]),
        "failedNew": rr["C1"]["failed"], "verdictNew": rr["C1"]["verdict"], "failedOld": res["C1"]["failed"],
        "gatesNew": gate_rows(rr["C1"]["gates"], "2 个百分点", "2020 年起"),
        "x4": {"cagr": r2(rr["x4Check"]["cagr"]), "mdd": r2(rr["x4Check"]["mdd"])},
        "replicationMaxAbsDiff": rp["maxAbsDiff"], "replicationRows": len(rp["rows"]),
    }
# CLARIFY-4：C2 补大商所（新浪，2019-07 起，结算价用收盘价）探索
_ed = HERE / "explore-dce.json"
if _ed.exists():
    ed = json.loads(_ed.read_text())
    rd = json.loads((HERE / "replication-dce.json").read_text())
    def _s(x):
        return {"cagr": r2(x["cagr"]), "mdd": r2(x["mdd"]), "sharpe": r2(x["sharpe"]), "from2015": r2(x["from2015"]), "from2023": r2(x["from2023"])}
    w = ed["window2019"]
    out["exploreDce"] = {
        "full": {k: _s(ed["full"]["stats"][k]) for k in ("C2", "B")}, "orig": {k: _s(ed["original"]["stats"][k]) for k in ("C2", "B")},
        "r5New": r3(ed["full"]["gates"]["R5"]["cagrDiff"]), "r5Old": r3(res["C2"]["gates"]["R5"]["cagrDiff"]),
        "failedNew": ed["full"]["failed"], "reading": ed["full"]["reading"], "gatesNew": gate_rows(ed["full"]["gates"], "1 个百分点", "2015 年起"),
        "win": {"start": w["start"], "withDce": {k: {"cagr": r2(w["withDce"][k]["cagr"]), "mdd": r2(w["withDce"][k]["mdd"])} for k in ("C2", "B")},
                "orig": {k: {"cagr": r2(w["original"][k]["cagr"]), "mdd": r2(w["original"][k]["mdd"])} for k in ("C2", "B")}},
        "nMedian": {"orig": float(np.median(ed["nVarieties"]["original"])), "withDce": float(np.median(ed["nVarieties"]["withDce"]))},
        "legFrom2023": {"withDce": r2(ed["legStats"]["withDce"]["from2023"]), "orig": r2(ed["legStats"]["original"]["from2023"])},
        "replicationMaxAbsDiff": rd["maxAbsDiff"], "replicationRows": len(rd["rows"]),
    }
dst = ROOT / "src/features/strategy-lab/data/cn-select-frontier.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
