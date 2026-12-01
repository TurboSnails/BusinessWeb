#!/usr/bin/env python3
"""L-119 页面数据导出：results.json + explore.json + signals.csv → src/features/strategy-lab/data/bofa-css.json。

只搬运已算好的数字，不重算任何收益。顺带核对 RESULTS.md 里写死的几个关键数字，不一致就拒绝导出。
用法：research-py/.venv/bin/python -I docs/research/bofa-css-2026-12-01/export_ui.py
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
ex = json.loads((HERE / "explore.json").read_text())

PREREG = "e71e19e70"
THETA = f"{r['theta']['expanding']:.2f}"
HORIZONS = ("21", "63", "126", "252")
PERIOD_LABEL = {"1990-1999": "1990–1999", "2000-2012": "2000–2012", "2013-2026": "2013–2026", "全期": "1990–2026"}
SIGNAL_LABEL = {"bofa": "美银官方", "replica": "复刻", "ofr": "OFR 对照"}


PLAIN = {"DAX已实现波动": "DAX 波动", "商业票据-国债": "商业票据利差", "VIX/VIX3M": "VIX 期限结构",
         "澳元日元下跌": "澳元兑日元下跌", "新兴市场股票波动": "新兴市场波动"}


def strip_code(name: str) -> str:
    """'R1 VIX' → 'VIX'；'S2 VIX/VIX3M' → 'VIX 期限结构'。"""
    bare = re.sub(r"^[A-Z]\d+\s+", "", name)
    return PLAIN.get(bare, bare)


def check(name, got, want):
    if got != want:
        raise SystemExit(f"与 RESULTS.md 不一致：{name} = {got}，RESULTS 写的是 {want}")


# ---------- 复刻像不像 ----------
cal = r["calibration"]["expanding"][THETA]
lag = {m["bofa"]: m["lag_days"] for m in cal["matched"]}
dates = [{"start": s["start"], "matched": s["n"] in lag, "lag": lag.get(s["n"])} for s in r["bofa_start_shares"]]
replication = {
    "auditRows": len(r["audit"]["rows"]),
    "auditMaxDiffRet": round(r["audit"]["max_abs_diff_ret"], 2),
    "auditMaxDiffDd": round(r["audit"]["max_abs_diff_dd"], 2),
    "components": len(r["components"]),
    "theta": round(r["theta"]["expanding"] * 100),
    "nReplica": cal["n_replica"],
    "hits": cal["hits"],
    "bofaN": len(r["bofa_start_shares"]),
    "f1": cal["f1"],
    "f1Theta35": r["calibration"]["expanding"]["0.35"]["f1"],
    "ofrF1": r["calibration_ofr"][f"{r['k_ofr']:.1f}"]["f1"],
    "ofrK": r["k_ofr"],
    "dates": dates,
}
check("theta", replication["theta"], 40)
check("hits", replication["hits"], 17)
check("nReplica", replication["nReplica"], 27)
check("f1", replication["f1"], 0.5862)

# ---------- 基准率 ----------
br = r["base_rate"]
base_rate = [
    {"id": "drawdown", "label": "2000–2012 年「15 次里 11 次之后跌超 5%」", **{k: br["2000_2012_drawdown_ge5"][k] for k in ("observed", "of")},
     "random": br["2000_2012_drawdown_ge5"]["random_expected"], "p": br["2000_2012_drawdown_ge5"]["p_value"]},
    {"id": "nearLow", "label": "2013–2025 年「16 次里 15 次在低点 5% 以内」", **{k: br["2013_2025_within5_of_low"][k] for k in ("observed", "of")},
     "random": br["2013_2025_within5_of_low"]["random_expected"], "p": br["2013_2025_within5_of_low"]["p_value"]},
]
check("base_rate.nearLow.p", round(base_rate[1]["p"], 2), 0.45)
check("base_rate.drawdown.p", base_rate[0]["p"], 0.0008)

# ---------- 触发后收益 ----------
events = []
for sig in ("bofa", "replica", "ofr"):
    for per in ("1990-1999", "2000-2012", "2013-2026"):
        e = r["events"][sig][per]
        if e["n_signals"] == 0:
            continue
        events.append({
            "signal": SIGNAL_LABEL[sig], "period": PERIOD_LABEL[per], "n": e["n_signals"],
            "h": {h: {"mean": e[h]["mean"], "median": e[h]["median"], "base": e[h]["uncond_mean"],
                      "baseMedian": e[h]["uncond_median"], "p": e[h]["perm_p"]} for h in HORIZONS},
        })
check("events.rows", len(events), 7)
rep90 = next(e for e in events if e["signal"] == "复刻" and e["period"] == "1990–1999")
check("复刻 1990s 63 日", (rep90["h"]["63"]["mean"], rep90["h"]["63"]["base"]), (1.92, 2.48))

# ---------- 当成策略（与 RESULTS 第 4 节同样的行） ----------
STRAT_ROWS = {
    "contrarian": [("bofa", "2000-2012"), ("bofa", "2013-2026"), ("bofa", "全期"),
                   ("replica", "1990-1999"), ("replica", "2013-2026"), ("replica", "全期")],
    "riskoff": [("bofa", "2000-2012"), ("bofa", "2013-2026"),
                ("replica", "1990-1999"), ("replica", "2000-2012"), ("replica", "2013-2026"), ("replica", "全期")],
}


def perf(x):
    return {"cagr": x["cagr"], "mdd": round(x["mdd"], 1), "sharpe": round(x["sharpe"], 2)}


strategies = {}
for kind, rows in STRAT_ROWS.items():
    out = []
    for sig, per in rows:
        s = r["strategies"][f"{kind}_{sig}"][per]
        out.append({"signal": SIGNAL_LABEL[sig], "period": PERIOD_LABEL[per],
                    "strategy": perf(s["strategy"]), "const": perf(s["same_avg_const"]), "avgWeight": s["avg_weight"]})
    strategies[kind] = out
check("逆向 复刻 全期", strategies["contrarian"][5]["strategy"]["cagr"], 5.33)
check("规避 美银 2000-2012", strategies["riskoff"][0]["strategy"]["cagr"], 3.03)

# ---------- L-120 触发后加到 1.3 倍（用户要求的事后变体） ----------
lev = json.loads((HERE / "lev.json").read_text())


def lev_row(sig, h=63, spread=0.010):
    return next(x for x in lev["rows"] if x["signals"] == sig and x["hold"] == h and x["spread"] == spread)


leverage = []
for sig, per in [("replica", "1990-1999"), ("replica", "2000-2012"), ("replica", "2013-2026"), ("replica", "全期"),
                 ("bofa", "全期")]:
    s = lev_row(sig)["segs"][per]
    leverage.append({"signal": SIGNAL_LABEL[sig], "period": "2000–2026" if sig == "bofa" else PERIOD_LABEL[per],
                     "strategy": perf(s["strategy"]), "hold": perf(s["hold100"]), "const": perf(s["same_avg_const"]),
                     "avgLev": s["avg_lev"]})
check("L-120 复刻全期", leverage[3]["strategy"]["cagr"], 5.60)
check("L-120 复刻全期回撤", leverage[3]["strategy"]["mdd"], -65.3)
lev_worst = lev_row("replica")["worst3"][0]
check("L-120 最差窗口", (lev_worst["start"], lev_worst["acwi_ret"]), ("2008-09-15", -27.52))
lev_h21 = lev_row("replica", 21)["segs"]["全期"]
check("L-120 21 日全期", (lev_h21["strategy"]["cagr"], lev_h21["same_avg_const"]["cagr"]), (5.89, 5.6))

# ---------- 当下读数 ----------
recent = [{"date": d["date"], "share": round(d["share"] * 100), "hitsN": len(d["hits"]), "n": d["n"],
           "ofr": d["ofr_d10_over_sd"]} for d in r["recent"][-6:]]
last = r["recent"][-1]
current = {"date": last["date"], "share": round(last["share"] * 100), "hitsN": len(last["hits"]), "n": last["n"],
           "hits": [strip_code(h) for h in last["hits"]],
           "ofrMax": max(d["ofr_d10_over_sd"] for d in r["recent"][-3:])}
check("当下占比", (current["share"], current["hitsN"], current["n"]), (38, 8, 21))

# signals.csv 最后一行应与 results.json 的当下读数一致
with (HERE / "signals.csv").open() as f:
    tail = list(csv.DictReader(f))[-1]
check("signals.csv 最后一天", (tail["date"], round(float(tail["share"]) * 100), tail["on"]), (current["date"], current["share"], "0"))

# ---------- 探索格摘要 ----------
rows = ex["rows"]
full_cagr = [x["segs"]["全期"]["strat_minus_const"]["cagr"] for x in rows]
full_sharpe = [x["segs"]["全期"]["strat_minus_const"]["sharpe"] for x in rows]
f10_63 = [x for x in rows if x["dd_filter"] == 0.10 and x["hold"] == 63]
explore = {
    "cells": ex["cells"],
    "cagrDiff": [min(full_cagr), max(full_cagr)],
    "sharpeDiff": [min(full_sharpe), max(full_sharpe)],
    "dd10_63_post2013": [min(x["segs"]["2013-2026"]["excess_mean"] for x in f10_63), max(x["segs"]["2013-2026"]["excess_mean"] for x in f10_63)],
    "dd10_63_post2013_n": [min(x["segs"]["2013-2026"]["n"] for x in f10_63), max(x["segs"]["2013-2026"]["n"] for x in f10_63)],
}
check("探索格数", explore["cells"], 27)

out = {
    "study": "L-119", "date": "2026-12-01", "prereg": PREREG, "dataTo": r["axis"][1],
    "replication": replication, "baseRate": base_rate, "events": events, "strategies": strategies,
    "current": current, "recent": recent, "explore": explore,
    "leverage": leverage, "levPrereg": "2392dd3c9",
}
dest = ROOT / "src/features/strategy-lab/data/bofa-css.json"
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
print(f"已导出 {dest.relative_to(ROOT)}（{dest.stat().st_size} 字节）")
print(json.dumps(explore, ensure_ascii=False))
