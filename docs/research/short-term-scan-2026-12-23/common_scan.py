"""L-161 公用：冻结检查、逐日统计、写结果。"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

import engine

HERE = Path(__file__).resolve().parent
ROOT, REL, OLD = HERE.parents[2], "docs/research/short-term-scan-2026-12-23", "docs/research/short-term-theme-2026-12-23"
CODE = [f"{REL}/{x}" for x in ("PLAN.md", "common_scan.py", "run_stock.py", "run_cb.py", "judge.py", "nnctrl.py", "cb_signal.py")] + [f"{OLD}/{x}" for x in ("engine.py", "lib.py", "signals.py")]
BLIND = "--blind" in sys.argv
LO, SPLIT = pd.Timestamp("2010-01-04"), pd.Timestamp("2017-01-01")


def frozen() -> str:
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True)
    for p in CODE:
        if git("cat-file", "-e", f"origin/main:{p}").returncode:
            raise SystemExit(f"还没有冻结：{p}")
    if git("diff", "--quiet", "origin/main", "--", *CODE).returncode:
        raise SystemExit("还没有冻结：代码或计划与 origin/main 不同")
    return git("log", "-1", "--format=%H", "origin/main", "--", *CODE).stdout.strip()


def daily(e: pd.DataFrame, col: str) -> pd.Series:
    return e.dropna(subset=[col]).groupby("day")[col].mean()


def stats(e: pd.DataFrame, col: str, cal, H: int, col2: str | None = None, split=SPLIT) -> dict:
    """信号日等权的均值、HAC t、移动块 p，以及过关要看的各个切面。"""
    x = e.dropna(subset=[col])
    if BLIND:
        v = x[col].to_numpy()
        x = x.assign(**{col: np.random.default_rng(len(x)).permutation(v - v.mean())})
    d = daily(x, col)
    one = pd.Series(1.0, d.index)
    r = engine.boot(d, one, cal, H) if len(d) >= 30 else {"mean": float(d.mean()), "n_days": len(d), "t_hac": None, "p_boot": None}
    m = lambda q: float(daily(x[q], col).mean()) if q.any() else None
    y = x["day"]
    out = r | {"n": len(x), "missing": int(len(e) - len(x)), "pooled": float(x[col].mean()), "median": float(x[col].median()), "before": m(y < split), "after": m(y >= split), "no2015": m(y.dt.year != 2015),
               "no_top1": m(x[col] <= x[col].quantile(.99)), "exp": m(x["exp"]), "val": m(~x["exp"].astype(bool)), "top10days": float(x.groupby("day").size().nlargest(10).sum() / len(x))}
    if col2:
        out["slip2"] = float(daily(e, col2).mean())
    return out


def finish_file(name: str, res: dict) -> None:
    if BLIND:
        def show(v, depth=0):
            return {k: show(x, depth + 1) if isinstance(x, dict) else x for k, x in v.items() if isinstance(x, dict) or k in ("n", "days", "n_days", "missing", "fill", "dist", "p_boot", "top10days", "halted", "open_limit_up", "last_signal", "deployed")}
        print(json.dumps(show(res), ensure_ascii=False, indent=1, default=float))
        return
    (HERE / f"results-{name}.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float))
    print("已写", f"results-{name}.json")
