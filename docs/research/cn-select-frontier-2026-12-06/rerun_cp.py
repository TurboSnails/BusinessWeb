"""L-137 C1 数据质量修正重算（CLARIFY-3，主实现）：规则、参数、门槛、种子与 SPEC 一字不改，
只把「转股价哪天变了」的来源从东财 SWAPPRICE（向前填充，缺口大）换成正股不复权收盘 × 100 ÷ 转股价值还原，
相对前一日变动超过 0.1% 算变化日（与 L-139 前推 SPEC 2.3 相同；窗口内向前填充，与 scripts/lib/cbond-bsdl-forward.mjs 的 impliedCp 相同）。
正股收盘取 L-139 已冻结的快照 docs/research/cbond-bs-dl-forward-2026-12-06/inputs-stock-closes.json.gz。

    research-py/.venv/bin/python -I docs/research/cn-select-frontier-2026-12-06/rerun_cp.py  → 同目录 rerun-cp.json
"""
import gzip
import importlib.util
import json
import math
import pathlib
import sys

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
_spec = importlib.util.spec_from_file_location("l137run", HERE / "run.py")
M = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(M)
L, D = M.L, M.D
CP_TOL = 0.001
WIN = 120
STOCKS = HERE.parent / "cbond-bs-dl-forward-2026-12-06/inputs-stock-closes.json.gz"


def load_stocks():
    raw = json.loads(gzip.decompress(STOCKS.read_bytes()))
    out = {}
    for code, (di, ci) in raw["stocks"].items():
        d = x = 0
        m = {}
        for dd, cc in zip(di, ci):
            d += dd
            x += cc
            m[raw["dates"][d]] = x / 100
        out[code] = m
    return out


def sigma_implied(i, j, stock_of_day):
    """第 i 日、第 j 只券：窗口 [i−120, i] 内还原转股价（窗口内向前填充），相对变动 ≤ 0.1% 的日子才用 CV 对数变化。"""
    lo = max(0, i - WIN)
    cvs = D.cval[lo:i + 1, j]
    cps, last = [], None
    for q, cv in enumerate(cvs):
        s = stock_of_day[lo + q]
        if np.isfinite(cv) and cv > 0 and s is not None and s > 0:
            last = 100 * s / cv
        cps.append(last)
    xs = []
    for t in range(1, len(cvs)):
        a, b, pa, pb = cvs[t - 1], cvs[t], cps[t - 1], cps[t]
        if not (np.isfinite(a) and np.isfinite(b) and a > 0 and b > 0) or pa is None or pb is None:
            continue
        if abs(pb / pa - 1) > CP_TOL:
            continue
        xs.append(math.log(b / a))
    if len(xs) < 60:
        return np.nan
    return float(np.std(xs, ddof=1) * math.sqrt(252))


def main():
    stocks = load_stocks()
    days = [str(d.date()) for d in D.cal]
    sig = np.full_like(M.SIGMA, np.nan)
    rank_days = sorted({t for t, _ in L.PTS_M})
    for j, c in enumerate(D.codes):
        sc = str(D.lst.get(c, {}).get("CONVERT_STOCK_CODE") or "")
        m = stocks.get(sc)
        if not m:
            continue
        sod = [m.get(d) for d in days]
        for i in rank_days:
            sig[i, j] = sigma_implied(i, j, sod)
    M.SIGMA = sig
    M._POOL_CACHE.clear()

    old = json.loads((HERE / "results.json").read_text())
    cb = M.cb_part()
    p_c2 = old["fut"]["placebo"]["p"]
    p_adj = L.holm([cb["placebo"]["p"], p_c2])
    navs = cb.pop("_navs")
    g = M.gates_c1(navs, navs["H"], cb.pop("_lag"), cb.pop("_cost2"), p_adj[0])
    main_ok = all(g[k]["pass"] for k in ("O1", "O2", "O3"))
    rob = [k for k in ("R1", "R2", "R3", "R4", "R5", "R6") if not g[k]["pass"]]
    verdict = "不通过" if not main_ok else ("部分成立（历史）" if rob else "历史未证伪")
    failed = [k for k in ("O1", "O2", "O3") if not g[k]["pass"]] + rob
    st = cb["stats"]
    x4_check = {"cagr": st["X4"]["cagr"], "mdd": st["X4"]["mdd"], "l139B": {"cagr": 19.3049, "mdd": -26.5233}}
    out = {
        "study": "L-137 C1 数据质量修正重算（CLARIFY-3）",
        "change": "转股价来源：SWAPPRICE 向前填充 → 正股收盘 × 100 ÷ 转股价值还原（窗口内向前填充），变动 > 0.1% 算变化日",
        "holm": {"C1": p_adj[0], "C2_original_p": p_c2},
        "C1": {"gates": g, "verdict": verdict, "failed": failed},
        "original": {"C1": {k: old["cb"]["stats"]["C1"][k] for k in ("cagr", "mdd", "sharpe")}, "verdict": old["C1"]["verdict"],
                     "failed": old["C1"]["failed"]},
        "stats": {k: st[k] for k in ("C1", "DL", "H", "X1", "X2", "X3", "X4")},
        "years": cb["years"], "crash2021": cb["crash2021"], "placebo": cb["placebo"],
        "x4Check": x4_check,
        "cbNavMonthly": {k: {str(d.date()): round(float(x), 6) for d, x in navs[k].resample("ME").last().items()} for k in ("C1", "DL", "H")},
    }

    def clean(o):
        if isinstance(o, dict):
            return {str(k): clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        if isinstance(o, (np.floating, float)):
            return None if not np.isfinite(o) else round(float(o), 6)
        if isinstance(o, np.integer):
            return int(o)
        if isinstance(o, np.bool_):
            return bool(o)
        return o

    (HERE / "rerun-cp.json").write_text(json.dumps(clean(out), ensure_ascii=False, indent=1))
    c1 = st["C1"]
    print("C1", verdict, failed, round(c1["cagr"], 4), round(c1["mdd"], 4), round(c1["sharpe"], 4))
    print("X4 check", round(x4_check["cagr"], 4), round(x4_check["mdd"], 4), "vs L-139 B 19.3049 / -26.5233")


if __name__ == "__main__":
    main()
