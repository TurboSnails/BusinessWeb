"""L-150 页面数据：results.json → src/features/strategy-lab/data/profit-cycle-cn.json（百分数，保留 2 位）。

用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/profit-cycle-cn-2026-12-16/export_ui.py
"""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
c = r["confirm"]["C1"]
P = lambda x: round(x * 100, 2)  # noqa: E731
R2 = lambda x: round(x, 2)  # noqa: E731


def row(name, v, note=""):
    return {"name": name, "cagr": P(v["C"]["cagr"]), "mdd": P(v["C"]["mdd"]), "hCagr": P(v["H"]["cagr"]), "hMdd": P(v["H"]["mdd"]),
            "avgPos": round(v["avg_pos"], 3), "halfMonths": v["half_months"], "score": R2(v["score"]), "scoreB": R2(v["score_Bavg"]),
            "p": round(v["R3_placebo"]["p_raw"], 3) if "R3_placebo" in v else None, "note": note}


EXP = [("E1_ppi_only", "只看 PPI 6 个月下降"), ("E2_eps_only", "只看盈利同比为负"), ("E3_ppi_level", "PPI 同比为负"),
       ("E4_either", "两项任一"), ("E5_no_extra_lag", "盈利不再晚一个月"), ("E6_zero", "全清版"),
       ("E7_and_m1m2", "再叠加 M1−M2 剪刀差下降"), ("E8_roe", "ROE 比一年前低"), ("E9_H00906", "用于中证 800"), ("E10_ppi_d3", "PPI 改 3 个月变化")]
half_runs, cur = [], None
for m, v in c["monthly"]:
    if v < 1 and cur is None:
        cur = [m, m]
    elif v < 1:
        cur[1] = m
    elif cur:
        half_runs.append(cur)
        cur = None
if cur:
    half_runs.append(cur)
now = r["current"][-1]
out = {
    "ledger": "L-150", "asOf": "2026-12-16", "window": c["window"], "verdict": c["verdict"],
    "main": {"C": {"cagr": P(c["C"]["cagr"]), "mdd": P(c["C"]["mdd"]), "sharpe": round(c["C"]["sharpe"], 3)},
             "H": {"cagr": P(c["H"]["cagr"]), "mdd": P(c["H"]["mdd"]), "sharpe": round(c["H"]["sharpe"], 3)},
             "B": {"cagr": P(c["Bavg"]["cagr"]), "mdd": P(c["Bavg"]["mdd"])},
             "avgPos": round(c["avg_pos"], 3), "halfMonths": c["half_months"], "months": c["n_decisions"], "switches": c["switches"],
             "score": R2(c["score"]), "scoreB": R2(c["score_Bavg"])},
    "gates": [
        {"id": "O1", "label": "用户目标：年化多出 > 回撤加深", "pass": c["O1"], "value": f"{c['score']:+.2f}"},
        {"id": "O2", "label": "护栏：年化不比持有少 1 个百分点以上", "pass": c["O2"], "value": f"{c['dCAGR_pp']:+.2f}"},
        {"id": "O3", "label": "胜过同平均仓位一直持有", "pass": c["O3"], "value": f"{c['score']:+.2f} 对 {c['score_Bavg']:+.2f}"},
        {"id": "R1", "label": "前后两半都成立", "pass": c["R1"], "value": " / ".join(f"{h['score']:+.2f}" for h in c["R1_halves"])},
        {"id": "R2", "label": "晚一个月仍成立", "pass": c["R2"], "value": f"{c['R2_lag']['score']:+.2f}"},
        {"id": "R3", "label": "时机胜过随机平移（Holm）", "pass": c["R3"], "value": f"p {c['R3_placebo']['p_raw']:.2f} → {c['R3_placebo']['p_holm']:.2f}"},
        {"id": "R4", "label": "去掉最好一段仍成立", "pass": c["R4"], "value": f"{c['R4_drop_best']['score']:+.2f}"},
        {"id": "R5", "label": "成本翻倍仍成立", "pass": c["R5"], "value": f"{c['R5_cost']['score']:+.2f}"},
    ],
    "halfRuns": half_runs,
    "episodes": [{"peak": e["peak"], "trough": e["trough"], "H": P(e["H_ret"]), "C": P(e["C_ret"]),
                  "E1": P(next(x for x in r["explore"]["E1_ppi_only"]["episodes"] if x["peak"] == e["peak"])["C_ret"]),
                  "E2": P(next(x for x in r["explore"]["E2_eps_only"]["episodes"] if x["peak"] == e["peak"])["C_ret"])} for e in c["episodes"]],
    "explore": [row(n, r["explore"][k]) for k, n in EXP],
    "report": {k: row(k, v) for k, v in r["report"].items()},
    "current": {"ppiMonth": now["ppi_month"], "ppi": now["ppi_yoy"], "dPPI6": R2(now["dPPI6"]), "g": P(now["g"]), "c1": now["c1"]},
}
for gate in out["gates"]:
    gate["value"] = gate["value"].replace("-", "−")  # 页面统一用 Unicode 减号
dst = ROOT / "src/features/strategy-lab/data/profit-cycle-cn.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("wrote", dst.relative_to(ROOT))
