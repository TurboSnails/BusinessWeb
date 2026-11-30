#!/usr/bin/env python3
"""L-097 独立复算：pandas 变换原始数据，SVD 与 OLS 重建信号，向量化组合和成本。"""
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
TOLERANCE = 1e-8
TIE = 1e-12


def read_snapshot(path, expected):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise SystemExit(f"输入校验失败：{path}")
    return json.loads(raw)


def transform():
    bw = read_snapshot(HERE / "inputs/bw.json", "89342580e983c8c354e6ce10e55f67d0777fbc876f186cb3f1fac9c01d08c6aa")
    raw = pd.DataFrame(bw["rows"], columns=bw["meta"]["columns"]).set_index("month")
    raw.index = pd.PeriodIndex(raw.index, freq="M")
    eligible = raw.nipo.where((raw.nipo > 0) & raw.ripo.notna(), 0)
    weighted = (eligible * raw.ripo.fillna(0)).rolling(12).sum()
    valid_nipo = raw.nipo.rolling(12).count().eq(12)
    ripo = (weighted / eligible.rolling(12).sum()).where(valid_nipo)
    return pd.DataFrame({"pdnd": raw.pdnd.shift(12), "ripo": ripo.shift(12), "nipo": raw.nipo.rolling(12).sum(),
                         "cefd": raw.cefd, "s": raw.s}).dropna()


def build_signals(factors):
    proxies = transform()
    direction = np.array([-1, 1, 1, -1, 1])
    c1, c2 = {}, {}
    for size in range(120, len(proxies) + 1):
        frame = proxies.iloc[:size]
        z = ((frame - frame.mean()) / frame.std()).to_numpy()
        _, _, vt = np.linalg.svd(z, full_matrices=False)
        scores = z @ (vt[0] * np.sign(vt[0] @ direction))
        c1[frame.index[-1]] = (scores <= scores[-1] + TIE).sum() / size >= 0.8
        next_return = factors.loc[frame.index[1:], "excess"].to_numpy()
        regressors = np.column_stack([np.ones(size - 1), next_return])
        _, slopes = np.linalg.lstsq(regressors, z[:-1], rcond=None)[0]
        loadings = np.column_stack([np.ones(len(slopes)), slopes])
        aligned = -np.linalg.lstsq(loadings, z.T, rcond=None)[0][1]
        c2[frame.index[-1]] = (aligned <= aligned[-1]).sum() / size >= 0.8
    return pd.DataFrame({"C1": c1, "C2": c2})


def model(returns, equity, cost):
    equity = np.asarray(equity)
    gross = (returns[:, 0] - returns[:, 1]) * equity + returns[:, 1]
    drift = equity * (1 + returns[:, 0]) / (1 + gross)
    turnover = np.r_[0, 2 * np.abs(equity[1:] - drift[:-1])]
    return gross - cost * turnover


def summarize(net, rf):
    wealth = np.r_[1, np.cumprod(1 + net)]
    excess = net - rf
    return {"cagr": float(wealth[-1] ** (12 / len(net)) - 1),
            "mdd": float(np.min(wealth / np.maximum.accumulate(wealth) - 1)),
            "sharpe": float(np.sqrt(12) * excess.mean() / excess.std(ddof=1))}


def summarize_set(asset_returns, targets, cost=0.0005):
    return {key: summarize(model(asset_returns, w, cost), asset_returns[:, 1]) for key, w in targets.items()}


def crisis_segments(market):
    wealth = np.r_[1, np.cumprod(1 + market)]
    highs = np.flatnonzero(wealth == np.maximum.accumulate(wealth))
    segments = []
    for peak, stop in zip(highs, np.r_[highs[1:], len(wealth)]):
        trough = peak + np.argmin(wealth[peak:stop])
        if wealth[trough] / wealth[peak] <= 0.85:
            segments.append(np.arange(peak, trough))
    return segments


def repeat_crisis_checks(out, asset_returns, positions, hot, levels):
    segments = crisis_segments(asset_returns[:, 0])
    crisis_months = np.concatenate(segments)
    net_base = model(asset_returns, positions["B"], 0.0005)
    placebo = {}
    omit = {}
    for key in ("C1", "C2"):
        actual = model(asset_returns, positions[key], 0.0005)
        log_diff = np.log1p(actual) - np.log1p(net_base)
        best = max(segments, key=lambda s: log_diff[s].sum())
        keep = np.ones(len(actual), dtype=bool)
        keep[best] = False
        rf = asset_returns[keep, 1]
        c, b = summarize(actual[keep], rf), summarize(net_base[keep], rf)
        omit[key] = {"logContribution": float(log_diff[best].sum()),
                     "remaining": {metric: c[metric] - b[metric] for metric in ("cagr", "mdd")}}

        actual_log = np.log1p(actual[crisis_months]).sum()
        tier_rank = np.searchsorted(levels, positions["B"])
        count = 0
        for shift in range(12, 596):
            shifted_rank = np.maximum(tier_rank - np.roll(hot[key].to_numpy(), shift), 0)
            net = model(asset_returns, levels[shifted_rank], 0.0005)
            count += np.log1p(net[crisis_months]).sum() >= actual_log - TIE
        placebo[key] = {"actualLogReturn": float(actual_log), "atLeastActual": int(count),
                        "p": float((1 + count) / 585)}
    ranked = sorted(placebo.values(), key=lambda row: row["p"])
    ranked[0]["holm"] = min(1, 2 * ranked[0]["p"])
    ranked[1]["holm"] = max(ranked[0]["holm"], ranked[1]["p"])
    out["robustness"].update({"R3": placebo, "R4": omit})


def independent():
    ff = read_snapshot(RESEARCH / "trend-1871-2026-11-26/inputs/ff-factors.json",
                       "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8")
    factors = pd.DataFrame(ff["rows"], columns=["month", "excess", "rf"]).set_index("month") / 100
    factors.index = pd.PeriodIndex(factors.index, freq="M")
    factors["market"] = factors["excess"] + factors["rf"]
    tiers = read_snapshot(RESEARCH / "robustness-2026-11-25/inputs.json",
                          "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41")["realtime"]
    tier = pd.Series({pd.Period(row["d"], freq="M"): row["pageFinal"] for row in tiers})
    names = ["defense", "lean-defense", "neutral", "lean-offense", "offense"]
    levels = np.array([0.30, 0.50, 0.70, 0.85, 1.0])
    months = pd.period_range("1975-08", "2026-02", freq="M")
    signals = build_signals(factors)
    asset_returns = factors.loc[months, ["market", "rf"]].to_numpy()

    def allocations(signal_lag, tier_lag):
        base = tier.loc[months - tier_lag].map({name: i for i, name in enumerate(names)}).to_numpy()
        hot = signals.reindex(months - signal_lag, fill_value=False)
        return {"B": levels[base],
                **{key: levels[np.maximum(0, base - hot[key].to_numpy())] for key in hot}}

    positions = allocations(2, 1)
    positions["H"] = np.ones(len(months))
    positions.update({f"CONST_{c}": np.full(len(months), positions[c].mean()) for c in ("C1", "C2")})
    out = {"main": summarize_set(asset_returns, positions), "windows": {}, "robustness": {}}
    windows = [
        ("H1", "1975-08", "2000-11"), ("H2", "2000-12", "2026-02"),
        ("2015", "2015-01", "2026-02"), ("2020", "2020-01", "2026-02"), ("2023", "2023-01", "2026-02"),
        ("BW_pre", "1975-08", "2006-08"), ("BW_post", "2006-09", "2026-02"),
        ("HJTZ_pre", "1975-08", "2015-03"), ("HJTZ_post", "2015-04", "2026-02"),
    ]
    for label, start, end in windows:
        selected = (months >= start) & (months <= end)
        out["windows"][label] = summarize_set(asset_returns[selected],
                                             {key: w[selected] for key, w in positions.items()})
    out["robustness"]["R2"] = summarize_set(asset_returns, allocations(3, 1))
    out["robustness"]["R2_both"] = summarize_set(asset_returns, allocations(3, 2))
    out["robustness"]["R5"] = summarize_set(asset_returns, positions, 0.001)
    hot = signals.reindex(months - 2)
    repeat_crisis_checks(out, asset_returns, positions, hot, levels)
    out["signals"] = {key: {"triggered": int(hot[key].sum()),
                            "reduced": int((positions[key] < positions["B"]).sum())}
                      for key in ("C1", "C2")}
    return out


def compare(actual, primary, path=()):
    if isinstance(actual, dict):
        for key, value in actual.items():
            yield from compare(value, primary[key], (*path, key))
    else:
        yield (".".join(path), abs(actual - primary))


def main():
    values = independent()
    primary_path = HERE / "results.json"
    primary_bytes = primary_path.read_bytes()
    primary = json.loads(primary_bytes)
    differences = dict(compare(values, primary))
    maximum = max(differences.values())
    failed = [key for key, diff in differences.items() if not np.isfinite(diff) or diff > TOLERANCE]
    report = {"matches": not failed, "checks": len(differences), "maxAbsDiff": maximum,
              "tolerance": TOLERANCE, "failed": failed, "resultsSha256": hashlib.sha256(primary_bytes).hexdigest(),
              "values": values}
    (HERE / "replication.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    print(f"{len(differences)} 项，最大差 {maximum:.3g}，不一致 {len(failed)} 项")
    if failed:
        raise SystemExit(f"独立复算不一致：{failed}")


if __name__ == "__main__":
    main()
