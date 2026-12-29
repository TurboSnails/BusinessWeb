"""补充预注册的长期分段与诊断。只写汇总，逐月序列留存本机。"""
from pathlib import Path
import json
import math

import numpy as np
import pandas as pd

from labkit import inputs, metrics
from labkit.types import Basis
import run


HERE = Path(__file__).resolve().parent
BASIS = Basis(years="periods", periods_per_year=12, excess_over="cash")
WINDOWS = [(1951, 2025), (1951, 1987), (1988, 2025), (2004, 2025), (2015, 2025)]
INDEX = pd.DatetimeIndex([run.month_end(m) for m in run.MONTHS[run.START - 1:]])


def subpath(nav, start, end):
    return nav.loc[f"{start - 1}-12-31":f"{end}-12-31"]


def panel(paths, cash, start, end):
    table = {}
    for name, (nav, traded) in paths.items():
        part = subpath(nav, start, end)
        row = metrics.summary(part, BASIS, cash)
        row["mdd"] = -row.pop("maxdd")
        row["traded"] = float(traded.loc[part.index[1:]].sum() / (end - start + 1))
        table[name] = row
        for key, diff in [("cagr", "delta"), ("mdd", "mdd_change")]:
            row[diff] = row[key] - table["B"][key]
    return table


def intervals(paths):
    """年度净增值取对数，配对抽取环上连续三年，转回复利年化差。"""
    yearly = np.column_stack([np.diff(np.log(paths[k][0].iloc[::12].to_numpy())) for k in ["E1", "B", "K"]])
    starts = np.random.default_rng(414).integers(75, size=(10000, 25, 1))
    years = ((starts + np.arange(3)) % 75).reshape(10000, 75)
    sample = np.expm1(yearly[years].mean(axis=1))
    return {k: np.quantile(sample[:, 0] - sample[:, j], [.025, .975]).tolist()
            for j, k in [(1, "E1_minus_B"), (2, "E1_minus_K")]}


def diagnose(flags, targets, paths):
    relative = np.log(paths["E1"][0] / paths["B"][0]).diff(60).dropna()
    wins = int((relative > 1e-12).sum())
    ties = int((relative.abs() <= 1e-12).sum())
    first = (run.START - 1) // 3 - 1
    last = (len(run.MONTHS) - 2) // 3 - 1
    return {
        "breakouts_1950Q3_2025Q3": sum(flags[first:last + 1]),
        "breakouts_with_lookback_1949Q4_2025Q3": sum(flags[first - 3:last + 1]),
        "half_weight_starts_including_initial": sum(x == .5 and (i == 0 or targets[i - 1] != .5)
                                                    for i, x in enumerate(targets)),
        "half_weight_months": targets.count(.5),
        "half_weight_ratio": targets.count(.5) / len(targets),
        "constant_stock_weight": float(np.mean(targets)),
        "rolling_60m": dict(wins=wins, ties=ties, total=len(relative), win_share=wins / len(relative)),
        "paired_95pct": intervals(paths),
        "mdd_2008": {k: -metrics.max_drawdown(subpath(v[0], 2008, 2008)).depth for k, v in paths.items()},
    }


def build():
    with inputs.linked_inputs(HERE) as folder:
        oil, market = run.read_inputs(folder)
    flags = run.breakouts(oil)
    cash = pd.Series([0.] + [f for _, f in market], index=INDEX)
    result = {}
    for label, rate, lag in [("main", run.RATE, 0), ("stress", 2 * run.RATE, 0), ("late", run.RATE, 1)]:
        targets = [run.weight(flags, t, lag) for t in range(run.START, len(run.MONTHS))]
        if label == "main":
            constant = float(np.mean(targets))
        paths = {}
        for k, weights in {"B": [1.] * len(market), "E1": targets, "K": [constant] * len(market)}.items():
            nav, turns = run.simulate(market, weights, rate)
            paths[k] = pd.Series(nav, index=INDEX), pd.Series(turns, index=INDEX[1:])
        result[label] = {f"{a}-01:{b}-12": panel(paths, cash, a, b) for a, b in WINDOWS}
        if label == "main":
            result["diagnostics"] = diagnose(flags, targets, paths)
    return result


def verify(result, frozen):
    for label, suffix in [("main", ""), ("stress", "@cost2x"), ("late", "@late")]:
        for code, name in [("b", "B"), ("s", "E1")]:
            row = result[label]["1951-01:2025-12"][name]
            for key in ["cagr", "maxdd", "vol", "sharpe"]:
                found = -row["mdd"] if key == "maxdd" else row[key]
                if not math.isclose(found, frozen[f"{code}.{key}{suffix}"], abs_tol=1e-12, rel_tol=0):
                    raise ValueError(f"与 labkit 主结果不一致 {code}.{key}{suffix}")


if __name__ == "__main__":
    result = build()
    verify(result, json.loads((HERE / "runs/1/results.json").read_text())["metrics"])
    local = HERE / "local"
    local.mkdir(exist_ok=True)
    annual = result["diagnostics"].pop("mdd_2008")
    (local / "mdd_2008.json").write_text(json.dumps(annual, indent=2, allow_nan=False) + "\n")
    (HERE / "summary.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
