#!/usr/bin/env python3
"""L-070 → src/features/strategy-lab/data/dead-cat-bounce-us.json（只导出页面展示用的汇总数字）。

用法：python3 docs/research/dead-cat-bounce-us-2026-11-30/export_ui.py
"""
from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "src/features/strategy-lab/data/dead-cat-bounce-us.json"


def r(x, d=4):
    return None if x is None else round(float(x), d)


def row(x, meta, cand, layer):
    d3 = x["S3"]["detail"]
    return {
        "events": meta[f"n_events_{cand}"], "months": meta[f"n_signal_months_{cand}"],
        "mean": r(x["inference"]["mean_x60"]), "t": r(x["inference"]["nw_t"], 2),
        "eventMean": r(x["inference"]["event_mean_excess"]),
        "s1": x["S1"]["pass"], "s2": x["S2"]["pass"], "s3": x["S3"]["pass"], "s5": x["S5"]["pass"],
        "volRatio": r(d3["vol_ratio"], 3), "mddFull": r(d3["mdd_full"]), "mddAvoid": r(d3["mdd_avoid"]),
        "sharpeFull": r(d3["sharpe_full"], 3), "sharpeAvoid": r(d3["sharpe_avoid"], 3),
        "placeboPct": r(d3["placebo_percentile"], 3), "placeboMean": r(d3["placebo"].get("mean"), 3),
        "avoidNet": r(x["S5"]["detail"]["avoid_net_mean"]), "costMean": r(x["S5"]["detail"]["cost_mean"]),
        "diagMean": r(x["diagnostics"]["diag_crash_no_bounce"]["mean_x60"]),
        "grade": x["grade"],
    }


def main():
    res = json.loads((HERE / "results.json").read_text())
    L = res["layers"]
    layers = {}
    for key in ("explore", "validate"):
        meta = L[key]["meta"]
        layers[key] = {"from": meta["date_start"][:4], "to": "2023-10" if key == "validate" else meta["date_end"][:4],
                       "C1": row(L[key]["C1"], meta, "C1", key), "C2": row(L[key]["C2"], meta, "C2", key)}
    v1 = L["validate"]["C1"]
    mc = v1["report"]["pool_mcap_2010"]
    surv = v1["report"]["survivorship_sensitivity"]
    variants = []
    for k, v in res["variants"].items():
        name, layer, cand = k.split("|")
        if cand != "C1":
            continue
        variants.append({"name": name, "layer": layer, "mean": r(v.get("mean_xH")), "hold": v.get("hold"),
                         "t": r(v.get("nw_t"), 2), "events": v.get("n_events")})
    by_year = {y: {"n": v["n_events"], "mean": r(v["mean_x60"])}
               for y, v in v1["report"]["by_signal_year"].items()}
    out = {
        "verdict": res["verdict"],
        "headline": {"volFull": r(v1["S3"]["detail"]["vol_full"]), "volAvoid": r(v1["S3"]["detail"]["vol_avoid"]),
                     "mddFull": r(v1["S3"]["detail"]["mdd_full"]), "mddAvoid": r(v1["S3"]["detail"]["mdd_avoid"]),
                     "sharpeFull": r(v1["S3"]["detail"]["sharpe_full"], 3),
                     "sharpeAvoid": r(v1["S3"]["detail"]["sharpe_avoid"], 3)},
        "layers": layers,
        "mcap2010": {"volRatio": r(mc["vol_ratio"], 3), "mddFull": r(mc["mdd_full"]), "mddAvoid": r(mc["mdd_avoid"])},
        "survivorship": {"eventMean": r(surv["event_mean_excess"]), "toS1": r(surv["delist_share_to_reach_S1_calendar"])},
        "breach": {k: r(v, 3) for k, v in v1["report"]["breach_trough_rate"].items()},
        "variants": variants,
        "byYear": by_year,
        "nCodes": res["meta"]["n_codes"],
        "trials": res["trials"]["n_recorded"],
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print("ok", OUT)


if __name__ == "__main__":
    main()
