#!/usr/bin/env python3
"""L-097 按冻结预注册计算组合、检验与报告项，只保存汇总统计。"""
from __future__ import annotations

import itertools
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
ROOT = HERE.parents[2]
MAIN_REPO = Path("/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb")
PREREG = "6f00bb62"

for directory in (HERE, RESEARCH / "strategy-optimize-r2-2026-11-30",
                  RESEARCH / "option-sentiment-us-2026-11-30"):
    sys.path.insert(0, str(directory))

import r2common as R2  # noqa: E402
import sentcommon as C  # noqa: E402
import signals as options  # noqa: E402

M = R2.M
add = C.add_month
MAIN = ("1975-08", "2026-02")
HALVES = {"H1": (MAIN[0], "2000-11"), "H2": ("2000-12", MAIN[1])}
RECENT = {year: (f"{year}-01", MAIN[1]) for year in ("2015", "2020", "2023")}
PUBLICATION = {
    "BW_pre": (MAIN[0], "2006-08"), "BW_post": ("2006-09", MAIN[1]),
    "HJTZ_pre": (MAIN[0], "2015-03"), "HJTZ_post": ("2015-04", MAIN[1]),
}
EVENTS = {
    "2022": ("2022-01", "2022-12"), "2021–22": ("2021-12", "2022-09"),
    "2000–02": ("2000-09", "2002-09"), "2020": ("2020-02", "2020-03"),
    "1987": ("1987-08", "1987-11"),
}
CANDIDATES = ("C1", "C2")
DOWN = {1.0: 0.85, 0.85: 0.70, 0.70: 0.50, 0.50: 0.30, 0.30: 0.30}
EPS = 1e-12


def load():
    for key in ("aqr", "bond", "gold"):
        if not M.P[key].is_file():
            M.P[key] = MAIN_REPO / M.P[key].relative_to(ROOT)
    manifest = json.loads((HERE / "inputs/manifest.json").read_text())
    for filename, sha in manifest["sha256"].items():
        if M.sha256(HERE / "inputs" / filename) != sha:
            M.stop(f"{filename} SHA 不符")
    return R2.load()


def sentiment(factors):
    proxies = C.bw_proxies()
    rec = C.recursive_sent(proxies)
    months = rec["months"]
    matrix = np.vstack([proxies[m] for m in months])
    aligned, ranks, rolling = {}, {}, {}
    for i in range(C.MIN_N - 1, len(months)):
        window = months[:i + 1]
        month = window[-1]
        z = (matrix[:i + 1] - matrix[:i + 1].mean(axis=0)) / matrix[:i + 1].std(axis=0, ddof=1)
        future = np.array([factors[add(m, 1)] for m in window[:-1]])
        centered = future - future.mean()
        slopes = (centered @ z[:-1]) / (centered @ centered)
        slopes -= slopes.mean()
        scores = -(z @ slopes) / (slopes @ slopes)
        aligned[month] = float(scores[-1])
        ranks[month] = float(np.mean(scores <= scores[-1]))
        recent_scores = z[-120:] @ np.array(rec["load"][month])
        rolling[month] = float(np.mean(recent_scores <= recent_scores[-1]))
    return rec, aligned, ranks, rolling


def signal_months(ranks, threshold, low=False):
    return {m for m, p in ranks.items() if (p <= threshold if low else p >= threshold)}


def portfolio(data, months, weights, cost=0.0005):
    return M.run_portfolio(months, lambda t: {"MKT": weights[t], "CASH": 1 - weights[t]}, data.sleeves, cost)


def weights(base, active, change=DOWN.__getitem__):
    return {t: change(w) if t in active else w for t, w in base.items()}


def drawdowns(returns, months):
    """从上一个高点到谷底；按到达前高的时点切分回撤。"""
    wealth = high = 1.0
    peak = add(months[0], -1)
    trough, bottom = None, 0.0
    for t in months:
        wealth *= 1 + returns[t]
        if wealth >= high:
            if trough is not None:
                yield {"peak": peak, "trough": trough, "mdd": bottom}
            high, peak = wealth, t
            trough, bottom = None, 0.0
        else:
            dd = wealth / high - 1
            if dd < bottom:
                trough, bottom = t, dd
    if trough is not None:
        yield {"peak": peak, "trough": trough, "mdd": bottom}


def stats(data, series, months, target):
    out = M.stats(series, months, data.RF)
    worst = min(drawdowns(series, months), key=lambda row: row["mdd"], default={})
    return {**out, "peak": worst.get("peak"), "trough": worst.get("trough"),
            "equity": float(np.mean([target[t] for t in months]))}


def evaluate(data, window, targets, cost=0.0005):
    months = M.months(*window)
    return {key: stats(data, portfolio(data, months, target, 0 if key == "H" else cost), months, target)
            for key, target in targets.items()}


def delta(candidate, baseline):
    return {k: candidate[k] - baseline[k] for k in ("cagr", "mdd")}


def net_log(returns, months):
    return math.fsum(math.log1p(returns[t]) for t in months)


def placebo(data, months, base, hot, crisis_months, actual):
    active = [t in hot for t in months]
    count = 0
    for shift in range(12, len(months) - 11):
        shifted = {t for i, t in enumerate(months) if active[(i - shift) % len(months)]}
        shifted_returns = portfolio(data, months, weights(base, shifted))
        count += net_log(shifted_returns, crisis_months) >= actual - EPS
    return {"n": len(months) - 23, "atLeastActual": count,
            "actualLogReturn": actual, "p": (1 + count) / (len(months) - 22)}


def defense(d):
    return d["mdd"] >= 0.03 and d["cagr"] >= -0.005


def direction(d):
    return d["mdd"] > EPS and d["cagr"] >= -0.01


def check_gates(result):
    main = result["main"]
    stresses = result["robustness"]
    for key in CANDIDATES:
        diff = delta(main[key], main["B"])
        gates = {
            "D1": diff["mdd"] >= 0.03,
            "D2": diff["cagr"] >= -0.005,
            "D3": main[key]["cagr"] > main[f"CONST_{key}"]["cagr"],
            "R1": all(direction(delta(result["windows"][half][key], result["windows"][half]["B"]))
                      for half in HALVES),
            "R2": defense(delta(stresses["R2"][key], stresses["R2"]["B"])),
            "R3": stresses["R3"][key]["holm"] <= 0.1,
            "R4": stresses["R4"][key]["remaining"]["mdd"] > EPS,
            "R5": defense(delta(stresses["R5"][key], stresses["R5"]["B"])),
            "R6": direction(delta(result["windows"]["2015"][key], result["windows"]["2015"]["B"])),
        }
        verdict = "不通过"
        if all(gates[k] for k in ("D1", "D2", "D3")):
            verdict = "历史未证伪" if all(gates.values()) else "部分成立（历史）"
        result["gates"][key] = {"pass": gates, "verdict": verdict}


def regression(readings, data, start, end):
    available = sorted(m for m in readings if start <= m <= end and add(m, 13) in data.MKT)
    x = np.column_stack((np.ones(len(available)), [readings[m] for m in available]))
    y = np.array([math.fsum(math.log1p(data.MKT[add(m, i)]) - math.log1p(data.RF[add(m, i)])
                           for i in range(2, 14)) for m in available])
    coeff = np.linalg.lstsq(x, y, rcond=None)[0]
    scores = x * (y - x @ coeff)[:, None]
    meat = scores.T @ scores
    for lag in range(1, 13):
        cross = scores[lag:].T @ scores[:-lag]
        meat += (1 - lag / 13) * (cross + cross.T)
    bread = np.linalg.inv(x.T @ x)
    variance = bread @ meat @ bread
    return {"n": len(available), "first": available[0], "last": available[-1],
            "slope": float(coeff[1]), "t": float(coeff[1] / np.sqrt(variance[1, 1]))}


def overlap(sets):
    out = {}
    for (ak, a), (bk, b) in itertools.combinations(sets.items(), 2):
        both = len(a & b)
        out[f"{ak} × {bk}"] = {"both": both, "nA": len(a), "nB": len(b),
                               "shareOfA": both / len(a) if a else None,
                               "shareOfB": both / len(b) if b else None,
                               "jaccard": both / len(a | b) if a | b else None}
    return out


def exploration(data, signals, base, pc, pls, rolling, umich, aaii):
    def at(ranks, threshold, low=False, lo=2, hi=2):
        return R2.window_set(signal_months(ranks, threshold, low), lo, hi)

    def full(_):
        return 1.0

    low = at(pc, 0.2, True)
    umich_pct = C.pct_exp(umich)
    bear_pct = C.pct_exp({m: row["bear"] for m, row in aaii.items()}, 60)
    spread_pct = C.pct_exp({m: row["spread"] for m, row in aaii.items()}, 60)
    mw, aw = ("1988-01", "2026-09"), ("1992-07", "2026-09")
    configurations = [
        ("递归情绪最热 10% 降档", MAIN, weights(base, at(pc, 0.90))),
        ("递归情绪最热 30% 降档", MAIN, weights(base, at(pc, 0.70))),
        ("递归情绪提早一个月", MAIN, weights(base, at(pc, 0.80, lo=1, hi=1))),
        ("过热时股票最多持 50%", MAIN, weights(base, at(pc, 0.80), lambda w: min(w, 0.50))),
        ("作者情绪指数，有前视", MAIN, weights(base, at(C.pct_exp(C.published("SENT")), 0.80))),
        ("作者去宏观情绪指数，有前视", MAIN, weights(base, at(C.pct_exp(C.published("SENT_ORTH")), 0.80))),
        ("递归情绪冰点补满", MAIN, weights(base, low, full)),
        ("近十年情绪冰点补满", MAIN, weights(base, at(rolling, 0.20, True), full)),
        ("过热降档、冰点补满", MAIN, weights(weights(base, at(pc, 0.80)), low, full)),
        ("密歇根信心高位降档", mw, weights(base, at(umich_pct, 0.80, lo=1, hi=1))),
        ("密歇根信心低位补满", mw, weights(base, at(umich_pct, 0.20, True, 1, 1), full)),
        ("AAII 看空多，补满三个月", aw, weights(base, at(bear_pct, 0.90, lo=1, hi=3), full)),
        ("AAII 多空差高，次月降档", aw, weights(base, at(spread_pct, 0.90, lo=1, hi=1))),
        ("AAII 多空差低，补满三个月", aw, weights(base, at(spread_pct, 0.10, True, 1, 3), full)),
        ("过热且跌破十个月均线才降档", MAIN,
         weights(base, {t for t in base.keys() & at(pc, 0.80) if not signals["T"][add(t, -1)]})),
        ("对齐情绪最热 10% 降档", MAIN, weights(base, at(pls, 0.90))),
    ]
    out = {}
    for i, (label, window, target) in enumerate(configurations, 1):
        months = M.months(*window)
        mid = (len(months) + 1) // 2
        targets = {"X": target, "B": base}
        parts = {"main": window, "H1": (months[0], months[mid - 1]), "H2": (months[mid], months[-1]),
                 "2015": ("2015-01", months[-1])}
        report = {}
        for key, part in parts.items():
            st = evaluate(data, part, targets)
            report[key] = {"stats": st["X"], "delta": delta(st["X"], st["B"])}
        out[f"X{i}"] = {"label": label, "window": window, **report,
                        "2022": M.cum(portfolio(data, M.months(*EVENTS["2022"]), target).values())}
    return out


def main():
    data, signals = load()
    factors = {m: x / 100 for m, x, _ in json.loads(M.P["ff"].read_text())["rows"]}
    rec, aligned, pls, rolling = sentiment(factors)
    pc = rec["pct"]
    months = M.months(*MAIN)
    if len(months) != 607 or sorted(pc) != M.months("1975-06", "2025-12") or pc.keys() != pls.keys():
        M.stop("主窗口或情绪读数的月份与预注册不符")
    all_months = M.months(MAIN[0], "2026-09")
    base = {t: data.w(t) for t in all_months}
    late_base = {t: data.w(t, lag=2) for t in months}
    signal = {name: signal_months(rank, 0.8) for name, rank in zip(CANDIDATES, (pc, pls))}
    hot = {key: R2.window_set(value, 2, 2) for key, value in signal.items()}
    late_hot = {key: R2.window_set(value, 3, 3) for key, value in signal.items()}
    targets = {"B": base, "H": dict.fromkeys(all_months, 1.0),
               **{key: weights(base, active) for key, active in hot.items()}}
    for key in CANDIDATES:
        avg = float(np.mean([targets[key][t] for t in months]))
        targets[f"CONST_{key}"] = dict.fromkeys(all_months, avg)
    main_stats = evaluate(data, MAIN, targets)
    windows = {key: evaluate(data, window, targets)
               for key, window in (HALVES | RECENT | PUBLICATION).items()}
    result = {"study": "L-097", "prereg": PREREG, "window": MAIN, "main": main_stats,
              "windows": windows, "windowBounds": HALVES | RECENT | PUBLICATION, "gates": {},
              "events": {key: {"window": window, **{
                  n: M.cum(portfolio(data, M.months(*window), targets[n], 0 if n == "H" else 0.0005).values())
                  for n in ("B", "H", *CANDIDATES)}} for key, window in EVENTS.items()}}
    delayed = {"B": base, **{key: weights(base, active) for key, active in late_hot.items()}}
    delayed_both = {"B": late_base, **{key: weights(late_base, active) for key, active in late_hot.items()}}
    robustness = {"R2": evaluate(data, MAIN, delayed), "R2_both": evaluate(data, MAIN, delayed_both),
                  "R3": {}, "R4": {}, "R5": evaluate(data, MAIN, targets, 0.001)}
    result["robustness"] = robustness
    returns = {key: portfolio(data, months, targets[key], 0 if key == "H" else 0.0005)
               for key in ("B", "H", *CANDIDATES)}
    reduced = {key: {t for t in months if targets[key][t] < base[t]} for key in CANDIDATES}
    crises = []
    for episode in drawdowns(data.MKT, months):
        if episode["mdd"] <= -0.15:
            segment = M.months(add(episode["peak"], 1), episode["trough"])
            crises.append((episode, segment))
    result["crises"] = [
        {**episode, "start": segment[0],
         "cumulative": {key: math.expm1(net_log(series, segment)) for key, series in returns.items()},
         "reducedMonths": {key: len(reduced[key].intersection(segment)) for key in CANDIDATES}}
        for episode, segment in crises
    ]
    combined = [t for _, segment in crises for t in segment]
    for key in CANDIDATES:
        robustness["R3"][key] = placebo(data, months, base, hot[key], combined, net_log(returns[key], combined))
        episode, segment = max(crises, key=lambda item: net_log(returns[key], item[1]) - net_log(returns["B"], item[1]))
        remaining = sorted(set(months) - set(segment))
        st = {n: stats(data, returns[n], remaining, targets[n]) for n in ("B", key)}
        robustness["R4"][key] = {**episode, "start": segment[0],
                                  "logContribution": net_log(returns[key], segment) - net_log(returns["B"], segment),
                                  "stats": st, "remaining": delta(st[key], st["B"])}
    ordered = sorted(robustness["R3"].values(), key=lambda row: row["p"])
    ordered[0]["holm"] = min(1, 2 * ordered[0]["p"])
    ordered[1]["holm"] = max(ordered[0]["holm"], ordered[1]["p"])
    check_gates(result)

    opt = options.build()
    l074 = R2.window_set(signals["S"], 1, 6).intersection(months)
    others = {"L-074": l074, "L-078 R1": {t for t in l074 if signals["T"][add(t, -1)]},
              "L-080 C1": options.window_months(opt["HI"], 1, 3).intersection(months),
              "L-080 NEG": options.window_months(opt["NEG"], 1, 1).intersection(months)}
    result["signals"] = {key: {"triggered": len(hot[key].intersection(months)), "reduced": len(reduced[key]),
                                "runs": [[r[0], r[-1]] for r in R2.runs(reduced[key], months)]}
                         for key in CANDIDATES}
    result["overlap"] = overlap(reduced | others)
    result["overlapTriggers"] = overlap({key: active.intersection(months) for key, active in hot.items()} | others)
    result["scaled"] = {}
    for key in CANDIDATES:
        kappa = main_stats[key]["equity"] / main_stats["B"]["equity"]
        scaled = {t: base[t] * kappa for t in months}
        result["scaled"][key] = {"kappa": kappa, **evaluate(data, MAIN, {key: scaled})[key]}

    aaii, umich = C.aaii_monthly(), C.umich_monthly()
    readings = {"S_rec": rec["S"], "AS": aligned, "AAII": {m: row["spread"] for m, row in aaii.items()},
                "ICS": umich}
    result["regression"] = {
        key: {window[0]: regression(series, data, *window)
              for window in (("1975-06", "1999-12"), ("2000-01", "2014-12"), ("2015-01", max(data.MKT)))}
        for key, series in readings.items()
    }
    site = json.loads(subprocess.check_output(
        ["git", "show", f"{PREREG}:public/data/us-market-data.json"], cwd=ROOT))
    cnn = site["series"]["fearGreed"]["history"]
    result["cnn"] = {"n": len(cnn), "first": cnn[0][0], "latest": cnn[-1]}
    result["exploration"] = exploration(data, signals, base, pc, pls, rolling, umich, aaii)

    test_months = M.months("1990-02", MAIN[1])
    direct_b = M.run_portfolio(test_months, lambda t: {"MKT": data.w(t), "CASH": 1 - data.w(t)}, data.sleeves)
    direct_h = M.cagr([data.MKT[t] for t in test_months])
    matched = evaluate(data, (test_months[0], test_months[-1]), {key: targets[key] for key in ("B", "H")})
    check = {"B": matched["B"]["cagr"] - M.cagr(direct_b.values()), "H": matched["H"]["cagr"] - direct_h}
    if any(check.values()):
        M.stop(f"同窗口直接复算不一致：{check}")
    result["inputChecks"] = {"L061MaxDiff": data.extra["reconcile"]["maxDiff"],
                             "directWindow": [test_months[0], test_months[-1]], "directCagrDiff": check}

    (HERE / "results.json").write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    print(json.dumps(result["gates"], ensure_ascii=False))


if __name__ == "__main__":
    main()
