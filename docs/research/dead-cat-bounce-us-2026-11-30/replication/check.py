#!/usr/bin/env python3
"""L-070 独立第二实现：按 PREREG.md 重写事件检测、主对照、事件段差、日历时间均值、NW t、S5 成本与
等权组合波动比，不 import L-051 run_main.py 或 run.py 的任何事件 / 推断 / 组合代码。

共用的只有数据层（usdata.build：读取、无成交日置空、月末底池、注册因子 vol_60d / dd_60 / rev_1m）与
factorlab 库函数（quantile_labels、tie_keys、滑点分档）。安慰剂与块自助是随机过程，不重算。

用法：cd research-py && .venv/bin/python ../docs/research/dead-cat-bounce-us-2026-11-30/replication/check.py
读取上级目录 results.json 与 events.csv，写 CROSSCHECK.json，打印逐项差异。
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import usdata  # noqa: E402

EXP = (pd.Timestamp("1996-01-01"), pd.Timestamp("2009-12-31"))
VAL = (pd.Timestamp("2010-01-01"), pd.Timestamp("2023-10-31"))
H = 60
COMM = 0.0001
TIERS = ((1e8, 0.0003), (2e7, 0.0008), (5e6, 0.0015), (0.0, 0.003))


def slip(adv):
    a = 0.0 if not np.isfinite(adv) else adv
    for thr, r in TIERS:
        if a >= thr:
            return r
    return TIERS[-1][1]


def detect(D, U_le):
    n, m = D.close.shape
    out = []
    for j in range(m):
        v = D.valid[:, j]
        if not v.any():
            continue
        px = D.close[:, j]
        bad = D.nli[:, j].copy()                    # 不复权 < 1 美元
        vi = np.flatnonzero(v)
        g = np.diff(vi) - 1
        bad[vi[1:][g >= 60]] = True                 # 长停牌复牌首日
        cb = np.concatenate([[0], np.cumsum(bad)])
        last = -10 ** 9
        i = 10
        while i < n:
            if i - last < 120 or not (v[i] and v[i - 10]) or px[i] / px[i - 10] - 1.0 > -0.25:
                i += 1
                continue
            lo, tr, sig = px[i], i, None
            for k in range(i + 1, min(n, i + 21)):
                if not v[k]:
                    continue
                if px[k] < lo:
                    lo, tr = px[k], k
                if px[k] >= lo * 1.1:
                    sig = k
                    break
            if sig is None or cb[sig + 1] - cb[i - 10] > 0:
                i += 1
                continue
            last = sig
            if U_le[sig, j]:
                sd = D.dates[sig]
                if EXP[0] <= sd <= EXP[1]:
                    lay = "explore"
                elif sd >= VAL[0] and sig + H < n and D.dates[sig + H] <= VAL[1]:
                    lay = "validate"
                else:
                    lay = None
                if lay:
                    out.append((j, sig, lay, i))
            i = sig + 1
    out.sort(key=lambda x: (x[1], D.codes[x[0]]))
    return out


def recent_crash(D):
    n, m = D.close.shape
    r10 = np.full((n, m), np.nan)
    with np.errstate(divide="ignore", invalid="ignore"):
        r10[10:] = np.where(D.valid[10:] & D.valid[:-10], D.close[10:] / D.close[:-10] - 1.0, np.nan)
    c = pd.DataFrame((r10 <= -0.25).astype(float)).rolling(30, min_periods=1).sum().to_numpy()
    return c > 0


def controls(D, U_le, evs, rc_flag):
    from factorlab.backtest import quantile_labels, tie_keys
    tie = tie_keys(D.codes)
    cache = {}
    res = []
    for j, s, lay, _ in evs:
        if s not in cache:
            pool = U_le[s] & D.valid[s]
            mc = quantile_labels(np.where(pool, D.mcap[s], np.nan), tie, 3)
            vo = quantile_labels(np.where(pool, D.feat["vol_60d"][s], np.nan), tie, 3)
            cache = {s: (pool, mc, vo)}
        pool, mc, vo = cache[s]
        base = pool & ~rc_flag[s]
        base[j] = False
        if np.isfinite(mc[j]) and np.isfinite(vo[j]):
            idx = np.flatnonzero(base & (mc == mc[j]) & (vo == vo[j]))
        else:
            idx = np.array([], int)
        if len(idx) < 10:
            idx = np.flatnonzero(base & (mc == mc[j])) if np.isfinite(mc[j]) else np.array([], int)
        res.append(idx)
    return res


def segments(D, j, s, idx, rc, rio):
    n = D.close.shape[0]
    if len(idx) == 0:
        return []
    v = D.valid[:, j]
    e = min(s + H, n - 1)
    if not v[e]:
        nxt = np.flatnonzero(v[e + 1:])
        if len(nxt):
            e = e + 1 + nxt[0]
        else:
            prv = np.flatnonzero(v[s + 1:e + 1])
            e = s + 1 + prv[-1] if len(prv) else s
    if e <= s:
        return []
    of = bool(D.has_open[s + 1, j])
    segs, ref, g = [], (D.open[s + 1, j] if of else D.close[s, j]), 1.0
    for t in range(s + 1, e + 1):
        row = rio[t, idx] if (t == s + 1 and of) else rc[t, idx]
        fin = np.isfinite(row)
        if fin.any():                                # 对照当日都无行情 → 记 0
            g *= 1.0 + row[fin].mean()
        if v[t]:
            segs.append((t, D.close[t, j] / ref - 1.0 - (g - 1.0)))
            ref, g = D.close[t, j], 1.0
    return segs


def nw_t(x, lag=60):
    x = np.asarray(x, float)
    n = len(x)
    mu = x.mean()
    c = x - mu
    s2 = c @ c / n
    for k in range(1, min(lag, n - 1) + 1):
        s2 += 2 * (1 - k / (lag + 1)) * (c[k:] @ c[:-k]) / n
    return mu, mu / math.sqrt(s2 / n)


def calendar(segs_list, mask, n):
    tot = np.zeros(n)
    cnt = np.zeros(n)
    for ok, sg in zip(mask, segs_list):
        if not ok:
            continue
        for t, d in sg:
            tot[t] += d
            cnt[t] += 1
    days = cnt > 0
    return tot[days] / cnt[days]


def ew_paths(D, U_lt, starts, picks):
    n, m = D.close.shape
    W = U_lt.astype(float)
    cprev = np.vstack([np.full((1, m), np.nan), D.close_ff[:-1]])
    with np.errstate(divide="ignore", invalid="ignore"):
        ron = np.where(D.has_open, D.open / cprev - 1, np.where(D.valid, D.close / cprev - 1, 0.0))
        rin = np.where(D.has_open, D.close / D.open - 1, 0.0)
    ron = np.nan_to_num(ron, nan=0.0, posinf=0.0, neginf=0.0)
    rin = np.nan_to_num(rin, nan=0.0, posinf=0.0, neginf=0.0)
    Ra = np.zeros((n, m), bool)
    Rb = np.zeros((n, m), bool)
    for s, j in zip(starts, picks):
        Ra[s + 1:min(n, s + H + 1), j] = True
        Rb[s + 2:min(n, s + H + 2), j] = True
    g = (1 + ron) * (1 + rin)
    with np.errstate(divide="ignore", invalid="ignore"):
        full = (W * g).sum(1) / W.sum(1) - 1
        Wb, Wa = W * ~Rb, W * ~Ra
        on = (Wb * ron).sum(1) / Wb.sum(1)
        inn = (Wa * g).sum(1) / (Wa * (1 + ron)).sum(1)
        av = (1 + on) * inn - 1
    full[W.sum(1) == 0] = np.nan
    return full, av


def perf(r):
    nav = np.cumprod(1 + r)
    sd = r.std(ddof=1)
    return sd * math.sqrt(252), (nav / np.maximum.accumulate(nav) - 1).min(), r.mean() / sd * math.sqrt(252)


def main():
    res = json.loads((HERE.parent / "results.json").read_text())
    ev_main = pd.read_csv(HERE.parent / "events.csv")
    D = usdata.build(with_mcap=False)
    n = D.close.shape[0]
    with np.errstate(divide="ignore", invalid="ignore"):
        prevok = np.vstack([np.zeros((1, D.close.shape[1]), bool), D.valid[:-1]])
        prevc = np.vstack([np.full((1, D.close.shape[1]), np.nan), D.close[:-1]])
        rc = np.where(D.valid & prevok, D.close / prevc, np.nan) - 1
        rio = np.where(D.has_open, D.close / D.open, np.nan) - 1
    rcf = recent_crash(D)
    report = {"checks": [], "max_abs_diff": 0.0}

    def cmp(name, a, b):
        d = abs(a - b) if (a is not None and b is not None) else float("inf")
        report["checks"].append({"item": name, "replication": a, "main": b, "abs_diff": d})
        report["max_abs_diff"] = max(report["max_abs_diff"], d)
        print(f"{name:45s} rep={a:+.10f} main={b:+.10f} diff={d:.2e}")

    keys = {}
    for cand, pool in (("C1", "broad"), ("C2", "large")):
        U_le, U_lt = D.pools[pool][0], D.pools[pool][1]
        evs = detect(D, U_le)
        keys[cand] = {(D.codes[j], s) for j, s, _, _ in evs}
        idxs = controls(D, U_le, evs, rcf)
        segs = [segments(D, j, s, idx, rc, rio) for (j, s, _, _), idx in zip(evs, idxs)]
        E = np.array([sum(d for _, d in sg) if sg else np.nan for sg in segs])
        # 事件清单逐条
        mine = pd.DataFrame({"code": [D.codes[j] for j, *_ in evs], "signal": [str(D.dates[s].date()) for _, s, _, _ in evs],
                             "layer": [x[2] for x in evs], "excess": E})
        main = ev_main[ev_main["cand"] == cand][["code", "signal", "layer", "event_excess"]].astype({"code": str, "signal": str})
        mg = mine.merge(main, on=["code", "signal"], how="outer", indicator=True)
        only = int((mg["_merge"] != "both").sum())
        both = mg[mg["_merge"] == "both"]
        lay_mis = int((both["layer_x"] != both["layer_y"]).sum())
        ex_diff = float(np.nanmax(np.abs(both["excess"].fillna(1e9) - both["event_excess"].fillna(1e9))))
        report["checks"].append({"item": f"{cand} 事件清单", "n_rep": len(mine), "n_main": len(main),
                                 "not_in_both": only, "layer_mismatch": lay_mis, "max_event_excess_diff": ex_diff})
        print(f"{cand} events rep={len(mine)} main={len(main)} not_in_both={only} layer_mismatch={lay_mis} max_excess_diff={ex_diff:.2e}")
        report["max_abs_diff"] = max(report["max_abs_diff"], ex_diff, float(only + lay_mis))
        lay = np.array([x[2] for x in evs])
        for layer, (a, b) in (("explore", EXP), ("validate", VAL)):
            R = res["layers"][layer][cand]
            lm = lay == layer
            x = calendar(segs, lm, n)
            mu, t = nw_t(x)
            cmp(f"{cand} {layer} 日历均值×60", mu * H, R["inference"]["mean_x60"])
            cmp(f"{cand} {layer} NW t", t, R["inference"]["nw_t"])
            has = lm & np.isfinite(E)
            cost = np.array([slip(D.adv[min(s + 1, n - 1), j]) + slip(D.adv[min(s + H + 1, n - 1), j]) + 2 * COMM
                             for j, s, _, _ in evs])
            cmp(f"{cand} {layer} S5 回避净收益", float(np.mean(-E[has] - cost[has])), R["S5"]["detail"]["avoid_net_mean"])
            st = np.array([s for _, s, _, _ in evs])[lm]
            pk = np.array([j for j, _, _, _ in evs])[lm]
            full, av = ew_paths(D, U_lt, st, pk)
            dm = ((D.dates >= a) & (D.dates <= b)) & np.isfinite(full) & np.isfinite(av)
            vf, mf, sf = perf(full[dm])
            va, ma, sa = perf(av[dm])
            cmp(f"{cand} {layer} S3 波动比", va / vf, R["S3"]["detail"]["vol_ratio"])
            cmp(f"{cand} {layer} S3 满仓 MDD", mf, R["S3"]["detail"]["mdd_full"])
            cmp(f"{cand} {layer} S3 回避 MDD", ma, R["S3"]["detail"]["mdd_avoid"])
            cmp(f"{cand} {layer} S3 回避夏普", sa, R["S3"]["detail"]["sharpe_avoid"])
            if cand == "C1":
                keys.setdefault("_segs", {})[layer] = (segs, lm, evs)
    for layer in ("explore", "validate"):
        segs, lm, evs = keys["_segs"][layer]
        not_c2 = np.array([(D.codes[j], s) not in keys["C2"] for j, s, _, _ in evs])
        x = calendar(segs, lm & not_c2, n)
        cmp(f"C1∖C2 {layer} 日历均值×60", x.mean() * H, res["layers"][layer]["C1"]["diagnostics"]["c1_minus_c2"]["mean_x60"])
    report["pass_1e-8"] = bool(report["max_abs_diff"] <= 1e-8)
    (HERE / "CROSSCHECK.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=float) + "\n")
    print("max_abs_diff", report["max_abs_diff"], "pass" if report["pass_1e-8"] else "FAIL")


if __name__ == "__main__":
    main()
