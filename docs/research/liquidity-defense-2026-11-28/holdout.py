"""L-047 留出期只读一次（PREREG「留出」一节）：2023-11-01 至 2026-11-30，规则与参数照主实现 run.py 原样，只把数据截止日放到锁箱结束。
不在 PREREG 判定之内，只报告。须在 factorlab cn 锁箱按 L-038 解封之后运行（2026Q4-cn 批次）。

    cd research-py && uv run python ../docs/research/liquidity-defense-2026-11-28/holdout.py  → 同目录 holdout.json
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("l047run", HERE / "run.py")
R = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(R)
UNSEALS = HERE.parents[2] / "research-py/factor-ledger/unseals.json"
assert any(u.get("market") == "cn" and u.get("batch_id") == "2026Q4-cn" for u in json.loads(UNSEALS.read_text())), "A 股锁箱尚未解封"
R.CUT = pd.Timestamp("2026-11-30")
HOLD = ("2023-11-01", "2026-11-30")


def main():
    main_res = json.loads((HERE / "results.json").read_text())["candidates"]
    w = R.load()
    s = R.market_series(w)
    trig = {"C1": s["LD"] >= R.LD_TH, "C2": (s["R"] >= R.R_TH) & s["below20"]}
    win = s.loc[HOLD[0]:HOLD[1]]
    M = win["M"].fillna(0.0)
    b0 = R.port(M, pd.Series(1.0, index=M.index))
    out = {"window": [str(win.index[0].date()), str(win.index[-1].date())], "days": len(win), "candidates": {}}
    for k, t in trig.items():
        e = R.exposure_from(t).loc[win.index]
        c = R.port(M, e)
        e_main = main_res[k]["avg_exposure"]
        bc_main = R.port(M, pd.Series(e_main, index=M.index))
        e_hold = float(e.mean())
        bc_hold = R.port(M, pd.Series(e_hold, index=M.index))
        eps = R.episodes(M)
        tt = t.loc[win.index].fillna(False)
        out["candidates"][k] = {
            "sharpe": R.sharpe(c), "sharpe_B0": R.sharpe(b0), "sharpe_Bc_mainAvg": R.sharpe(bc_main), "sharpe_Bc_holdAvg": R.sharpe(bc_hold),
            "dS": R.sharpe(c) - R.sharpe(b0), "maxdd": R.maxdd(c), "maxdd_B0": R.maxdd(b0), "maxdd_Bc_mainAvg": R.maxdd(bc_main),
            "maxdd_Bc_holdAvg": R.maxdd(bc_hold), "cum": float((1 + c).prod() - 1), "cum_B0": float((1 + b0).prod() - 1),
            "avg_exposure": e_hold, "avg_exposure_main": e_main, "trigger_days": int(tt.sum()),
            "trigger_dates": [str(d.date()) for d in tt.index[tt.to_numpy()]], "days_reduced": int((e < 1).sum()),
            "episodes": [[str(a.date()), str(b.date())] for a, b in eps],
            "ep_loss_cand": R.ep_loss(c, eps), "ep_loss_B0": R.ep_loss(b0, eps), "ep_loss_Bc_mainAvg": R.ep_loss(bc_main, eps),
        }
    # 报告：2024-01-02 至 2024-02-07 微盘股踩踏段（事先在 README 点名）
    seg = ("2024-01-02", "2024-02-07")
    m = M.loc[seg[0]:seg[1]]
    out["microcap2024"] = {"window": list(seg), "B0": float((1 + m).prod() - 1),
                           **{k: float((1 + R.port(m, R.exposure_from(t).loc[m.index])).prod() - 1) for k, t in trig.items()},
                           "maxLD": float(win["LD"].loc[seg[0]:seg[1]].max())}
    (HERE / "holdout.json").write_text(json.dumps(out, indent=2, ensure_ascii=False, default=float) + "\n")
    for k, r in out["candidates"].items():
        print(k, f"S {r['sharpe']:.3f} B0 {r['sharpe_B0']:.3f} Bc(main) {r['sharpe_Bc_mainAvg']:.3f} dS {r['dS']:+.3f} | DD {r['maxdd']:.3f} B0 {r['maxdd_B0']:.3f} | cum {r['cum']:.3f} B0 {r['cum_B0']:.3f} | trig {r['trigger_days']} avgE {r['avg_exposure']:.3f}")
    print(out["microcap2024"])


if __name__ == "__main__":
    main()
