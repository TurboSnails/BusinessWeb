"""L-137 CLARIFY-4 探索：C2 补大商所品种（新浪逐合约，信号月 ≥ 2019-07，结算价用收盘价代替）。import run.py，只替换 fut_data.load。

    research-py/.venv/bin/python -I docs/research/cn-select-frontier-2026-12-06/explore_dce.py  → 同目录 explore-dce.json
"""
import gzip
import importlib.util
import json
import pathlib
import sys

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
_spec = importlib.util.spec_from_file_location("l137run", HERE / "run.py")
M = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(M)
FD = M.fut_data
ORIG_LOAD = FD.load
START = "2019-07"


def load_with_dce():
    by_date, pairs = ORIG_LOAD()
    dce = json.loads(gzip.decompress((HERE / "inputs-dce-sina.json.gz").read_bytes()))
    for d, rows in dce["rows"].items():
        if d[:7] >= START and d in by_date:
            by_date[d] = by_date[d] + rows
    return by_date, pairs


def run(with_dce):
    FD.load = load_with_dce if with_dce else ORIG_LOAD
    fut = M.fut_part()
    F = fut["_F"]
    port = fut["_port"]
    c2c, c2b = fut["_cost2"]
    old = json.loads((HERE / "results.json").read_text())
    p_adj = M.L.holm([old["cb"]["placebo"]["p"], fut["placebo"]["p"]])[1]
    g = M.gates_c2(F, port["C2"], port["B"], fut["_lag"], c2c, c2b, p_adj)
    a = F.window(START)
    win = {k: F.stats(port[k], a) for k in ("C2", "B", "H")}
    n_by_month = dict(zip(F.months, F.n))
    return fut, g, win, n_by_month, F


def main():
    fo, go, wo, no, _ = run(False)
    old = json.loads((HERE / "results.json").read_text())
    so = fo["stats"]["C2"]
    chk = {k: abs(so[k] - old["fut"]["stats"]["C2"][k]) for k in ("cagr", "mdd", "sharpe")}
    chk["R5"] = abs(go["R5"]["cagrDiff"] - old["C2"]["gates"]["R5"]["cagrDiff"])
    assert max(chk.values()) < 1e-6, chk
    fd, gd, wd, nd, F = run(True)
    main_ok = all(gd[k]["pass"] for k in ("O1", "O2", "O3"))
    rob = [k for k in ("R1", "R2", "R3", "R4", "R5", "R6") if not gd[k]["pass"]]
    reading = "不通过" if not main_ok else ("部分成立（历史）" if rob else "历史通过")
    months_after = [m for m in F.months if m >= START]
    out = {
        "study": "L-137 CLARIFY-4 探索：C2 补大商所（新浪，2019-07 起，结算价用收盘价）",
        "reproduceOriginal": chk,
        "full": {"stats": {k: fd["stats"][k] for k in ("C2", "B", "H")}, "gates": gd, "reading": reading,
                 "failed": [k for k in ("O1", "O2", "O3") if not gd[k]["pass"]] + rob, "placebo": fd["placebo"]},
        "original": {"stats": {k: fo["stats"][k] for k in ("C2", "B", "H")}, "failed": old["C2"]["failed"]},
        "window2019": {"start": START, "withDce": wd, "original": wo},
        "nVarieties": {"original": [no[m] for m in months_after], "withDce": [nd[m] for m in months_after], "months": months_after},
        "legStats": {"withDce": fd["legStats"]["C2"], "original": fo["legStats"]["C2"]},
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

    (HERE / "explore-dce.json").write_text(json.dumps(clean(out), ensure_ascii=False, indent=1))
    print("reproduce", chk)
    s = fd["stats"]["C2"]
    print("full C2+DCE", reading, out["full"]["failed"], round(s["cagr"], 3), round(s["mdd"], 2), round(s["sharpe"], 3), "R5", round(gd["R5"]["cagrDiff"], 3))
    print("2019-07+", {k: (round(wd[k]["cagr"], 2), round(wd[k]["mdd"], 2)) for k in wd}, "orig", {k: (round(wo[k]["cagr"], 2), round(wo[k]["mdd"], 2)) for k in wo})
    print("n varieties median orig/with", float(np.median(out["nVarieties"]["original"])), float(np.median(out["nVarieties"]["withDce"])))


if __name__ == "__main__":
    main()
