#!/usr/bin/env python3
"""L-090 导出页面数据：results.json + replication.json → src/features/strategy-lab/data/predictor-zoo-us.json。
第二实现不一致时停止。百分比字段统一乘 100、保留 4 位小数。"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / "src/features/strategy-lab/data/predictor-zoo-us.json"

res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("停止：第二实现不一致")

r4 = lambda v: round(v * 100, 4)  # noqa: E731

VAR_LABEL = {
    "dp": "股息价格比", "dy": "股息率", "ep": "盈利价格比", "de": "派息率", "svar": "股票波动", "bm": "账面市值比",
    "ntis": "净发行", "tbl": "短期国债利率", "lty": "长期国债收益率", "ltr": "长期国债收益", "tms": "期限利差",
    "dfy": "违约利差", "dfr": "违约收益利差", "infl": "通胀（晚一个月）",
    "ma_1_9": "均线 MA(1,9)", "ma_1_12": "均线 MA(1,12)", "ma_2_9": "均线 MA(2,9)", "ma_2_12": "均线 MA(2,12)",
    "ma_3_9": "均线 MA(3,9)", "ma_3_12": "均线 MA(3,12)", "mom_9": "动量 MOM(9)", "mom_12": "动量 MOM(12)",
}
OLD = {"dp": "L-001/002", "dy": "L-001/002", "ep": "L-001/002", "bm": "L-001/002", "tms": "v2.2", "dfy": "v2.2 · L-022",
       "tbl": "v2.2", "lty": "v2.2", "infl": "v2.2", **{k: "v2.2 均线" for k in VAR_LABEL if k.startswith(("ma_", "mom_"))}}
POOL_LABEL = {"POOL": "22 个预测等权（主信号）", "MEAN_U": "不加限制的等权（RSZ 原写法）", "MEDIAN_CT": "中位数",
              "MACRO_CT": "只用 14 个宏观变量", "TECH_CT": "只用 8 个技术信号", "NOOVERLAP_CT": "去掉与旧研究重叠的变量（5 个）",
              "KITCHEN": "14 个宏观变量放进同一个回归"}


def s(x):
    return {"cagr": r4(x["cagr"]), "mdd": r4(x["mdd"]), "sharpe": round(x["sharpe"], 4),
            "avgEquity": round(x.get("avgEquity", 1.0) * 100, 2), "ddPeak": x.get("ddPeak"), "ddTrough": x.get("ddTrough")}


main = {}
for k in ("C1", "C2", "B", "H", "CONST_C1", "CONST_C2"):
    m = res["main"][k]
    main[k] = {**s(m["main"]), "h1": r4(m["h1"]["cagr"]), "h2": r4(m["h2"]["cagr"]),
               "since2015": s(m["since2015"]), "since2020": r4(m["since2020"]["cagr"]), "since2023": r4(m["since2023"]["cagr"])}

gates = {c: {"type": g["type"], "verdict": g["verdict"], "failed": g["failed"],
             "rows": [{"id": r["id"], "label": r["label"], "pass": r["pass"], "text": r["text"]} for r in g["rows"]]}
         for c, g in res["gates"].items()}

dv = res["describe"]["vars"]
variables = [{"id": v, "label": VAR_LABEL[v], "old": OLD.get(v), "group": "tech" if v.startswith(("ma_", "mom_")) else "macro",
              **{p: r4(dv[v]["ct"][p]["r2"]) for p in ("P1", "P2", "P3", "ALL")}} for v in VAR_LABEL]
pools = [{"id": k, "label": POOL_LABEL[k], **{p: r4(res["describe"]["pools"][k][p]["r2"]) for p in ("P1", "P2", "P3", "ALL")},
          "pAll": round(res["describe"]["pools"][k]["ALL"]["cw_p"], 4)} for k in POOL_LABEL]

explore = [{k: (r4(e[k]) if k in ("cagr", "mdd", "dB", "dH", "dMdd", "r6dB", "r6dMdd") else (round(e[k], 4) if k == "sharpe" else e[k]))
            for k in ("id", "label", "cagr", "mdd", "sharpe", "dB", "dH", "dMdd", "r6dB", "r6dMdd")} for e in res["explore"]]

crisis = [{"peak": c["peak"], "trough": c["trough"], **{k: round(c[k] * 100, 2) for k in ("H", "B", "C1", "C2")}} for c in res["crisis"]]
pl = res["gateDetail"]["placebo"]
latest_t = max(res["dLatest"])
ui = {
    "study": "L-090", "date": res["date"], "prereg": "fc01f4a3",
    "dataEnd": "2025-12", "window": {"start": res["data"]["main"][0], "end": res["data"]["main"][1]},
    "main": main, "gates": gates, "variables": variables, "pools": pools, "explore": explore, "crisis": crisis,
    "dSharePos": {k: round(v * 100, 1) for k, v in res["describe"]["dSharePos"].items()},
    "placebo": {"C1": round(pl["C1"]["holm"], 4), "C2": round(pl["C2"]["holm"], 4), "shifts": pl["shifts"]},
    "shtintP3": r4(res["describe"]["shtint"]["P3"]["r2"]),
    "latest": {"month": latest_t, "dBp": round(res["dLatest"][latest_t] * 100, 4)},
    "replicationMaxDiff": rep["maxDiff"],
}
OUT.write_text(json.dumps(ui, ensure_ascii=False, indent=1) + "\n")
print(f"写入 {OUT.relative_to(ROOT)}")
