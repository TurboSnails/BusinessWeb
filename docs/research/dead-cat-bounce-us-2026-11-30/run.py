#!/usr/bin/env python3
"""L-070 主实现（PREREG.md，冻结提交 1ff32269）。探索层 + 验证层；不读锁箱。

事件检测、对照、日历时间推断、组合路径、安慰剂、成本公式全部调用 L-051 主实现 run_main.py 的同一份函数
（l051.py 按路径载入，只改分层日期与种子）；美股数据层见 usdata.py。

用法：cd research-py && .venv/bin/python ../docs/research/dead-cat-bounce-us-2026-11-30/run.py [--quick]
输出（本目录）：results.json、events.csv（不入库）、trials.jsonl
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import usdata  # noqa: E402
from l051 import L, SEED, patch_layers, relayer  # noqa: E402

PREREG_COMMIT = "1ff32269"
HOLD = 60
POOLS = (("C1", "broad"), ("C2", "large"))


def fnum(x):
    return L.fnum(x)


def ps(full, avoid, okd):
    ok = okd & np.isfinite(full) & np.isfinite(avoid)
    a, b = L.perf(full[ok]), L.perf(avoid[ok])
    return {"vol_full": a["vol"], "vol_avoid": b["vol"], "vol_ratio": b["vol"] / a["vol"],
            "mdd_full": a["mdd"], "mdd_avoid": b["mdd"], "sharpe_full": a["sharpe"], "sharpe_avoid": b["sharpe"],
            "ann_ret_full": a["ann_ret"], "ann_ret_avoid": b["ann_ret"], "n_days": a["n_days"],
            "date_start": None}


def run_pool(D, cand, pool_name, cm, sm, quick):
    print(f"=== {cand} / {pool_name} ===", flush=True)
    E = usdata.use_pool(D, pool_name)
    events_all, sigs, skips = L.detect_events(E)
    relayer(events_all, D.dates)
    layer_counts = pd.Series([e["layer"] for e in events_all]).value_counts().to_dict()
    print("  layers", layer_counts, flush=True)
    events = [e for e in events_all if e["layer"] in ("explore", "validate")]
    L.assign_controls(E, events, sigs)
    pairs = L.build_pairs(E, events)
    diag = L.build_pairs(E, events, key="diag")
    pool = L.Pool(E, ew=True)
    ev = L.Evaluator(E, events, pairs, diag, pool, cm, sm)
    pool_mc = L.Pool(E, ew=False)            # 报告项：SEC 市值加权（2010 起才有）
    full_mc = pool_mc.full()
    layer_arr = np.array([e["layer"] for e in events])
    out, internal = {}, {}
    for layer in ("explore", "validate"):
        lm = layer_arr == layer
        print(f"  {layer} n={int(lm.sum())}", flush=True)
        res = ev.evaluate(lm, layer, cand)
        dm = ev.layer_days(layer)
        okd = dm & np.isfinite(ev.full)
        starts, picks = ev.s_arr[lm], ev.j_arr[lm]
        rep = {}
        rep["pool_Bc_cash"] = {**ps(ev.full, pool.avoid(starts, picks, cash=True), okd),
                               "note": "剔除权重放现金：危机后等价于市场择时，不能作为回避选股有效的证据"}
        if layer == "validate":
            okm = dm & np.isfinite(full_mc) & (pool_mc.sA > 0)
            rep["pool_mcap_2010"] = {**ps(full_mc, pool_mc.avoid(starts, picks), okm),
                                     "note": "SEC 总股本 × 收盘的市值加权（覆盖约一半证券，缺市值者权重 0）"}
        br, vm = L.breach_and_vol(E, events, lm)
        rep["breach_trough_rate"], rep["event_vol_mdd_vs_control"] = br, vm
        from factorlab.guard import split_codes
        ex_codes = set(split_codes([e["code"] for e in events], "explore"))
        sp = {}
        for part in ("explore70", "validate30"):
            pm = np.array([(e["code"] in ex_codes) == (part == "explore70") for e in events], bool) & lm
            _, xp = ev.calendar(pm)
            sp[part] = {"mean_x60": fnum(xp.mean() * HOLD) if len(xp) else None, "n_events": int(pm.sum())}
        rep["split_70_30"] = sp
        # 退市敏感性（近似）：事件层平均超额 m_e；每 1% 事件补 −100% 约使均值下降 1 个百分点
        used = lm & pairs.has
        m_e = float(pairs.E[used].mean())
        m_c = res["inference"]["mean_x60"]
        rep["survivorship_sensitivity"] = {
            "event_mean_excess": m_e,
            "calendar_mean_x60": m_c,
            "delist_share_to_reach_zero_event": max(0.0, m_e),
            "delist_share_to_reach_S1_calendar": max(0.0, (m_c or 0.0) + 0.015),
            "note": "近似：假设 x 比例的事件在窗口内以 −100% 退市、对照不变，均值约下降 x × 100 个百分点",
        }
        # 逐年（信号年）日历时间均值
        yr = np.array([D.dates[e["s"]].year for e in events])
        by_year = {}
        for y in sorted(set(yr[lm])):
            _, xy = ev.calendar(lm & (yr == y))
            by_year[int(y)] = {"n_events": int((lm & (yr == y)).sum()),
                               "mean_x60": fnum(xy.mean() * HOLD) if len(xy) else None}
        rep["by_signal_year"] = by_year
        rep["explore_cross_2010_n"] = int(sum(e["cross_2015"] for e in events if e["layer"] == "explore")) if layer == "explore" else None
        res["report"] = rep
        internal[layer] = res
    return dict(E=E, events=events, events_all=events_all, sigs=sigs, skips=skips, pairs=pairs, ev=ev,
                layer_arr=layer_arr, layer_counts=layer_counts, internal=internal)


def run_variants(D, R):
    out = {}
    specs = [("bounce_05", dict(bounce=0.05)), ("bounce_15", dict(bounce=0.15)),
             ("cooldown_60", dict(cooldown=60)), ("cooldown_180", dict(cooldown=180))]
    for cand, pool_name in POOLS:
        E = usdata.use_pool(D, pool_name)
        for name, kw in specs:
            print(f"  variant {cand} {name}…", flush=True)
            evs, sigs, _ = L.detect_events(E, **kw)
            relayer(evs, D.dates)
            evs = [e for e in evs if e["layer"] in ("explore", "validate")]
            L.assign_controls(E, evs, sigs)
            pr = L.build_pairs(E, evs)
            for layer in ("explore", "validate"):
                em = np.array([e["layer"] == layer for e in evs], bool)
                out[f"{name}|{layer}|{cand}"] = L.variant_block(E, evs, pr, em, layer)
        base = R[cand]
        for hold in (20, 120):
            print(f"  variant {cand} window {hold}…", flush=True)
            pr = L.build_pairs(base["E"], base["events"], hold=hold)
            for layer in ("explore", "validate"):
                em = base["layer_arr"] == layer
                out[f"avoid_window_{hold}|{layer}|{cand}"] = L.variant_block(base["E"], base["events"], pr, em, layer, hold=hold)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true", help="冒烟：2008 起、安慰剂/自助缩小，输出 *.quick.*")
    args = ap.parse_args()
    t0 = time.time()
    patch_layers(boot_n=200 if args.quick else 10000)
    if args.quick:
        L.PLACEBO_N = 20
    from factorlab.backtest import cost_model, slippage_model
    cm, sm = cost_model("us"), slippage_model("us")
    D = usdata.build(with_mcap=True, quick=args.quick)
    inputs = {}
    for rel in ("us/prices.parquet", "us/securities.parquet", "us/actions.parquet", "us_sec/derived/events.parquet"):
        inputs[rel] = L.sha256(usdata.ROOT / "research-py/factor-data" / rel)

    R = {cand: run_pool(D, cand, pool_name, cm, sm, args.quick) for cand, pool_name in POOLS}

    # C1 ∖ C2（宽池里不在大盘池事件集合中的事件）
    c2_keys = {(e["code"], e["s"]) for e in R["C2"]["events"]}
    layers_out = {}
    for layer in ("explore", "validate"):
        r1 = R["C1"]
        lm = r1["layer_arr"] == layer
        not_c2 = np.array([(e["code"], e["s"]) not in c2_keys for e in r1["events"]], bool)
        _, xx = r1["ev"].calendar(lm & not_c2)
        c1mc2 = {"mean_x60": fnum(xx.mean() * HOLD) if len(xx) else None, "n_events": int((lm & not_c2).sum()),
                 "n_c1_in_c2": int((lm & ~not_c2).sum())}
        res1 = r1["internal"][layer]
        ok = c1mc2["mean_x60"] is not None and c1mc2["mean_x60"] <= 0
        res1["gates"]["c1_minus_c2_excess_le_0"] = ok
        res1["diagnostics"]["c1_minus_c2"] = c1mc2
        if res1["grade"] == "支持" and not ok:
            res1["grade"] = "部分成立"
        hp = L.holm({"C1": res1["inference"]["nw_p_onesided"],
                     "C2": R["C2"]["internal"][layer]["inference"]["nw_p_onesided"]})
        meta = {"date_start": str(L.LAYER_RANGE[layer][0].date()), "date_end": str(L.LAYER_RANGE[layer][1].date())}
        for cand in ("C1", "C2"):
            meta[f"n_events_{cand}"] = int((R[cand]["layer_arr"] == layer).sum())
            meta[f"n_signal_months_{cand}"] = int(len({D.dates[e["s"]].strftime("%Y-%m") for e in R[cand]["events"] if e["layer"] == layer}))
        layers_out[layer] = {"meta": meta, "C1": L.strip(res1), "C2": L.strip(R["C2"]["internal"][layer]), "holm": hp}

    print("variants…", flush=True)
    variants = run_variants(D, R)

    def eligible(c):
        return layers_out["explore"][c]["grade"] == "支持" and layers_out["validate"][c]["grade"] == "支持"

    def s1_both(c):
        return layers_out["explore"][c]["S1"]["pass"] and layers_out["validate"][c]["S1"]["pass"]

    def any_support(c):
        return any(layers_out[l][c]["grade"] == "支持" for l in ("explore", "validate"))

    verdict = {}
    for c in ("C1", "C2"):
        if eligible(c):
            user = "有效（历史支持，幸存者偏差 B，不能单独采用）"
        elif s1_both(c) or any_support(c):
            user = "部分有效"
        else:
            user = "无效"
        verdict[c] = {"explore": layers_out["explore"][c]["grade"], "validate": layers_out["validate"][c]["grade"],
                      "eligible": eligible(c), "user": user}
    v1 = layers_out["validate"]["C1"]
    headline = {"layer": "validate", "candidate": "C1",
                "pool_vol_full": v1["S3"]["detail"]["vol_full"], "pool_vol_avoid": v1["S3"]["detail"]["vol_avoid"],
                "pool_mdd_full": v1["S3"]["detail"]["mdd_full"], "pool_mdd_avoid": v1["S3"]["detail"]["mdd_avoid"],
                "event_excess_sign": ("na" if v1["inference"]["mean_x60"] is None else
                                      "negative" if v1["inference"]["mean_x60"] < 0 else "non_negative"),
                "placebo_vol_ratio_percentile": v1["S3"]["detail"]["placebo_percentile"]}

    now = pd.Timestamp.now(tz="UTC").isoformat()
    trials = []
    for layer in ("explore", "validate"):
        for cand in ("C1", "C2"):
            r = layers_out[layer][cand]
            trials.append({"ts": now, "market": "us", "event": "prereg_trial", "ledger": "L-070", "prereg_commit": PREREG_COMMIT,
                           "family": "us_crash_rebound", "zone": layer, "candidate": cand, "variant": None,
                           "mean_x60": r["inference"]["mean_x60"], "nw_t": r["inference"]["nw_t"],
                           "n_events": r["diagnostics"]["n_events"], "grade": r["grade"], "exploratory": False})
    for k, v in variants.items():
        trials.append({"ts": now, "market": "us", "event": "prereg_trial", "ledger": "L-070", "prereg_commit": PREREG_COMMIT,
                       "family": "us_crash_rebound", "zone": v.get("layer"), "candidate": k.split("|")[-1],
                       "variant": k.split("|")[0], "mean_x60": v.get("mean_x60"), "nw_t": v.get("nw_t"),
                       "n_events": v.get("n_events"), "grade": None, "exploratory": True})

    rows = []
    for cand in ("C1", "C2"):
        r = R[cand]
        costs = r["ev"].event_costs()
        for i, e in enumerate(r["events"]):
            rows.append({"cand": cand, "code": e["code"], "crash_start": D.dates[e["crash_start"]].date(),
                         "crash_end": D.dates[e["crash_end"]].date(), "trough": D.dates[e["trough"]].date(),
                         "signal": D.dates[e["s"]].date(), "layer": e["layer"], "n_ctrl": len(e["ctrl"]),
                         "ctrl_vol_relaxed": e["ctrl_relaxed"], "n_diag": len(e["diag"]),
                         "event_excess": r["pairs"].E[i] if r["pairs"].has[i] else np.nan, "cost_roundtrip": costs[i]})

    size_screen = {k: v[3] for k, v in D.pools.items()}
    payload = {
        "meta": {"ledger": "L-070", "preregCommit": PREREG_COMMIT,
                 "preregPath": "docs/research/dead-cat-bounce-us-2026-11-30/PREREG.md",
                 "impl": "main-python（复用 L-051 run_main.py 函数）", "seed": SEED, "quick": bool(args.quick),
                 "placebo_n": L.PLACEBO_N, "boot_n": L.BOOT_N,
                 "survivorship": "B：证券表只含 2026-11-26 仍上市的证券，无退市股",
                 "n_codes": int(len(D.codes)), "panel": [str(D.dates[0].date()), str(D.dates[-1].date())],
                 "size_screen": size_screen,
                 "notes": ["只经 load_market('us', mode=explore/validate) 读取，可见上界 2023-11-01（锁箱未读）",
                           "第 9 条 no_limit_inferred 槽位 = 不复权收盘 < 1 美元（PREREG）",
                           f"runtime_sec={time.time() - t0:.0f}"]},
        "inputs": inputs,
        "counts": {c: {"layers": {k: int(v) for k, v in R[c]["layer_counts"].items()},
                       "skips": {("low_price_lt1" if k == "no_limit_inferred" else k): int(v) for k, v in R[c]["skips"].items()}}
                   for c in ("C1", "C2")},
        "headline": headline,
        "layers": layers_out,
        "variants": L.strip(variants),
        "trials": {"logPath": "docs/research/dead-cat-bounce-us-2026-11-30/trials.jsonl", "n_recorded": len(trials),
                   "n_effective": len({(t["variant"], t["candidate"]) for t in trials})},
        "verdict": verdict,
    }
    suffix = ".quick" if args.quick else ""
    (HERE / f"results{suffix}.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str) + "\n")
    pd.DataFrame(rows).to_csv(HERE / f"events{suffix}.csv", index=False)
    with (HERE / f"trials{suffix}.jsonl").open("w") as f:
        for t in trials:
            f.write(json.dumps(L.strip(t), ensure_ascii=False) + "\n")
    print(json.dumps(verdict, ensure_ascii=False))
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
