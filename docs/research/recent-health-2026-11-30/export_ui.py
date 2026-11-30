#!/usr/bin/env python3
"""L-094 页面数据导出：results.json（第二实现一致后）→ src/features/strategy-lab/data/recent-health.json。

百分数一律 ×100 保留 2 位；夏普保留 2 位；滚动读数为个百分点保留 1 位。只导出汇总，不导出任何月度收益。
用法：python3 docs/research/recent-health-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["allOk"]:
    raise SystemExit("第二实现不一致，不导出")
R = res["rules"]

META = [
    # id, 名称, 市场, 对照, 类型, 原研究结论, 一句话
    ("v22", "现行综合策略 v2.2（不借钱）", "美股", "持有大盘", "防守", "现行规则",
     "防守还在：2015 年起最大回撤 −19.2%，大盘 −24.8%；但代价变大，每年少赚 3.7 个百分点，2020 年起少赚 5.3。"),
    ("m13", "M13（v2.2 × 1.3，借钱）", "美股", "持有大盘", "进攻", "收益目标配置",
     "借到 1.3 倍也没追上大盘：2015 年起 12.0% 对 13.5%，2020 年起 11.5% 对 15.0%，回撤和大盘差不多；比不借钱的 v2.2 仍多约 2 个百分点。"),
    ("l037", "L-037 板块轮动（12−1 动量前 3）", "美股", "持有大盘", "效率（夏普）", "通过",
     "2015 年起年化略高（14.2% 对 13.5%），但夏普更低（0.69 对 0.77）；2023 年起大幅落后（11.4% 对 21.6%），最近 36 个月少 7.4 个百分点。"),
    ("l026", "L-026 防守倾斜（30% 低波十行业）", "美股", "49 行业市场", "效率（夏普）", "通过（取 P2）",
     "2015 年起年化少 2.0 个百分点、夏普 0.71 对 0.77，回撤只浅 2 个百分点；2010 年后从没出现过「明显有效」的 36 个月。"),
    ("l042", "L-042 风格轮动 R2（除美国发达）", "海外", "10 条风格腿等权", "效率（夏普）", "通过；锁箱确认",
     "2015 年至 2023-10 夏普 0.30 对等权 0.26；锁箱段 2023-11 至 2026-09 1.46 对 1.20（已公布，未重算）。但同一锁箱段美国反而输（1.34 对 1.49）。"),
    ("l055", "L-055 管理期货卫星（M13 + ≤15% 管理期货）", "美股", "M13", "进攻", "通过（历史）",
     "方向还在，但几乎只剩零头：对 M13 2015 年起 +0.32、2020 年起 +0.14、2023 年起 +0.07 个百分点；ETF 实盘近似 2023 年起反而少 0.26。"),
    ("l078", "L-078 R2 谷底回补 + 管理期货补位", "美股", "现行 v2.2", "进攻", "历史未证伪",
     "对现行 2015 年起 +2.0、2020 年起 +2.9 个百分点，回撤一样；但仍低于持有大盘（12.1% 对 13.8%），2023 年起只多 0.08、回撤深 2.1；ETF 实盘近似 2023 年起少 0.4。"),
    ("l004", "L-004 朋友 ETF 择时（择时 + 只认金叉）", "A 股", "持有各指数（15 个）", "防守", "部分通过",
     "防守很稳：2015 年起 15 个指数的回撤全部更浅（中位数浅 27 个百分点）；收益一半赢一半输（年化差中位数 −0.9）。"),
    ("l062", "L-062 空仓时持红利低波", "A 股", "持有各指数（15 个）", "进攻", "探索，不判定",
     "2015 年起年化差中位数 +5.2 个百分点、回撤浅 21；但主要是红利低波本身强——一直持有红利低波（9.0%）比它还高。"),
    ("l057", "L-057 股债性价比（ERP）三档", "A 股", "同平均仓位恒定持有", "防守", "不稳定（进入前推）",
     "2015 年起回撤比同平均仓位浅 4.7 个百分点、年化多 0.6；但 2023 年起回撤反而深 1.0（年化多 2.4）。幅度都小，原研究「不稳定」不变。"),
    ("l069", "L-069 金银比 + VIX 双高全买白银", "美股 / 白银", "同期 SPY", "事件", "前推中",
     "2015 年起 10 笔平均多 3.2 个百分点，但只赢 5 笔、中位数 −0.25，主要靠 2020-07 一笔 +34.5；2020 年起 7 笔赢 4 笔。"),
    ("l039", "L-039 BTC 日线 200 日均线择时", "加密", "持有 BTC", "防守", "旧史不通过",
     "防守还在（2020 年起回撤 −65.7% 对 −76.7%），但收益明显落后：2020 年起 28.1% 对 36.2%，2023 年起 29.5% 对 39.4%。"),
]
EXTRA_NAMES = {"V22": "现行 v2.2", "EW": "11 板块等权", "H": "持有大盘", "E1": "现行 + 管理期货（E1）", "Bmf": "现行 v2.2",
               "R1": "风格轮动 R1", "MKT": "除美国发达大盘", "R0": "原版择时（空仓拿现金）", "lowvol": "一直持有红利低波",
               "B0": "持有沪深 300 全收益"}


def P(x):
    return None if x is None else round(x * 100, 2)


def trip(s):
    return {"cagr": P(s["cagr"]), "mdd": P(s["mdd"]), "sharpe": round(s["sharpe"], 2)}


def span(e):
    if not e:
        return None
    return {"start": e["start"], "end": e["end"], "excess": round(e["excess"] * 100, 1), "ddDiff": round(e["ddDiff"] * 100, 1)}


rules = []
for rid, name, market, bench, kind, orig, line in META:
    v = R[rid]
    rule = {"id": rid, "name": name, "market": market, "bench": bench, "kind": kind, "original": orig,
            "verdict": v["verdict"], "line": line, "end": v["end"], "windows": []}
    for w, row in v["windows"].items():
        if rid == "l069":
            if row.get("n"):
                rule["windows"].append({"key": w, "n": row["n"], "slvMean": round(row["slvMean"], 2), "spyMean": round(row["spyMean"], 2),
                                        "excessMean": round(row["excessMean"], 2), "excessMedian": round(row["excessMedian"], 2),
                                        "wins": row["wins"], "adv": row["judge"]["adv"]})
            continue
        if not row:
            rule["windows"].append({"key": w, "missing": True})
            continue
        o = {"key": w, "from": row["from"], "to": row["to"], "S": trip(row["S"]), "B": trip(row["B"]),
             "adv": row["judge"]["adv"], "other": row["judge"]["other"], "extras": []}
        if rid in ("l004", "l062"):
            o["dCagr"], o["dMdd"] = P(row["dCagrMedian"]), P(row["dMddMedian"])
            o["beatCagr"], o["beatMdd"] = row["beatCagr"], row["beatMdd"]
        else:
            o["dCagr"], o["dMdd"] = P(row["S"]["cagr"] - row["B"]["cagr"]), P(row["S"]["mdd"] - row["B"]["mdd"])
        for k, s in row.items():
            if isinstance(s, dict) and "cagr" in s and k not in ("S", "B") and k in EXTRA_NAMES and not (rid == "l055" and k == "Bmf"):
                o["extras"].append({"name": EXTRA_NAMES[k], **trip(s)})
        rule["windows"].append(o)
    if rid != "l069":
        ep = v["rolling"]["episodes"]
        rule["rolling"] = {"lastGood": span(ep["lastGood"]), "lastBad": span(ep["lastBad"]), "latest": span(ep["latest"]),
                           "goodShare": round(ep["goodShare"] * 100), "badShare": round(ep["badShare"] * 100),
                           "yearEnd": [[m, round(a * 100, 1), round(b * 100, 1)] for m, a, b in v["rolling"]["yearEnd"]]}
    rules.append(rule)

lock = R["l042"]["lockbox"]
etf = R["etf"]
ETF_ROWS = [("B", "现行 v2.2（SPY + BIL）"), ("E1", "现行 + 管理期货（DBMF / KMLM 各半）"), ("R2", "R2 回补 + 管理期货"),
            ("M13", "M13（借钱，BIL + 1.5%）"), ("C1", "M13 + 管理期货"), ("H", "持有 SPY")]
out = {
    "study": "L-094", "date": "2026-11-30", "prereg": "04c43d6a", "trials": 0,
    "counts": {k: sum(1 for r in rules if r["verdict"] == k) for k in ("仍有效", "减弱", "已失效", "样本太短")},
    "rules": rules,
    "e1": {"verdict": R["l055_e1"]["verdict"],
           "windows": [{"key": w, "S": trip(r["S"]), "B": trip(r["B"])} for w, r in R["l055_e1"]["windows"].items()]},
    "etf": {"from": etf["from"], "to": etf["to"], "note": etf["note"],
            "rows": [{"id": k, "label": lab, **{w: trip(etf["windows"][w][k]) for w in ("2021", "2023")}} for k, lab in ETF_ROWS],
            "refillMonths": etf["refillMonths"]},
    "lockbox": {"hold": lock["hold"], "dxus": {k: round(lock["dxus"][k]["sharpe"], 2) for k in ("R2", "B0", "R1", "MKT")},
                "us": {k: round(lock["us"][k]["sharpe"], 2) for k in ("R2", "B0")}, "em": {k: round(lock["em"][k]["sharpe"], 2) for k in ("R2", "B0")}},
    "events": [{"signal": e["signal"], "sell": e["sell"], "slv": round(e["slv"], 2), "spy": round(e["spy"], 2), "excess": round(e["excess"], 2)}
               for e in R["l069"]["events"]],
    "replication": {"items": rep["items"], "maxDiff": rep["maxDiff"]},
}
(ROOT / "src/features/strategy-lab/data/recent-health.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(out["counts"], ensure_ascii=False))
