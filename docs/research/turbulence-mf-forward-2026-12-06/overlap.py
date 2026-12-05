#!/usr/bin/env python3
"""L-138 冻结前的口径核对与预期分布（只用已看过的历史；结果 → overlap.json，只存汇总，不存任何月度收益序列）。

1. 复现 L-132 X4（KF 11 板块湍流、AQR 模拟管理期货、KF 大盘与现金，1987-01 至 2026-05）。
2. 口径替换一：湍流改用 9 只 SPDR 板块 ETF（Yahoo 复权月收益，1999-01 起），与 KF 版逐月对比信号。
3. 口径替换二：管理期货改用 DBMF / KMLM 各半（Yahoo 复权），与 AQR 模拟版对比月收益。
4. 组合层：在重叠期逐项替换（只换信号 / 只换管理期货 / 全换成实盘口径：ETF 湍流 + DBMF/KMLM + SPY + BIL），报 X4 与现行 B。
5. 预期分布：按 SPEC 第 5 节的判定公式，在已看过的历史上滚动 36 / 60 个月回放。

用法：research-py/.venv/bin/python -I overlap.py
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "vol-defense-frontier-2026-12-06"))
import common as C  # noqa: E402

M = C.M
D = C.load_modules()
RF = D.RF
TURB_KF = C.sector_turbulence(D)
FLAG_KF = C.turb_flags(TURB_KF)
SECTORS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]


def load_etf():
    man = json.loads((HERE / "inputs/MANIFEST.json").read_text())
    p = HERE / "inputs/etf_month_end.json"
    if hashlib.sha256(p.read_bytes()).hexdigest() != man["etf_month_end.json"]:
        M.stop("etf_month_end.json SHA 不符")
    raw = json.loads(p.read_text())["series"]
    out = {}
    for s, rows in raw.items():
        last = {d[:7]: v for d, v in rows}
        ms = sorted(last)
        out[s] = {b: last[b] / last[a] - 1 for a, b in zip(ms, ms[1:]) if M.add_month(a, 1) == b}
    return out


ETF = load_etf()
ETF_MS = M.months("1999-01", "2026-11")
TURB_ETF = C.turbulence({m: [ETF[s][m] for s in SECTORS] for m in ETF_MS}, ETF_MS)
FLAG_ETF = C.turb_flags(TURB_ETF)
MF_LIVE = {m: (ETF["DBMF"][m] + ETF["KMLM"][m]) / 2 for m in M.months("2021-01", "2026-11")}


def h(flags, t):
    return 0.5 if flags[M.add_month(t, -1)] else 1.0


def st(series, ms, rf):
    s = M.stats(series, ms, rf)
    return {k: (round(float(v), 6) if k != "n" else v) for k, v in s.items()}


def portfolios(ms, flags, eq, mf, cash):
    sl = {"EQ": eq, "MF": mf, "CASH": cash}
    x4 = M.run_portfolio(ms, lambda t: {k: v for k, v in {"EQ": D.w(t) * h(flags, t), "MF": D.w(t) * (1 - h(flags, t)),
                                                          "CASH": 1 - D.w(t)}.items() if v != 0}, sl)
    b = M.run_portfolio(ms, lambda t: {k: v for k, v in {"EQ": D.w(t), "CASH": 1 - D.w(t)}.items() if v != 0}, sl)
    c2 = M.run_portfolio(ms, lambda t: {k: v for k, v in {"EQ": D.w(t) * h(flags, t), "CASH": 1 - D.w(t) * h(flags, t)}.items()
                                        if v != 0}, sl)
    return x4, b, c2


def judge(x, b, bs, ms):
    """SPEC 第 5 节：返回 (D1, D2, D3, 结论)。"""
    rx, rb, rs = [x[t] for t in ms], [b[t] for t in ms], [bs[t] for t in ms]
    cx, cb, cs = M.cagr(rx), M.cagr(rb), M.cagr(rs)
    mx, mb = M.mdd(rx), M.mdd(rb)
    d1, d2, d3 = mx - mb >= 0.03, cx >= cb - 0.005, cx > cs
    if d1 and d2 and d3:
        v = "confirmed"
    elif mx < mb - 1e-12 or cx < cb - 0.01:
        v = "rejected"
    else:
        v = "uncertain"
    return d1, d2, d3, v, cx - cb, mx - mb


def bs_series(ms, flags, eq, cash):
    c = sum(D.w(t) * h(flags, t) for t in ms) / sum(D.w(t) for t in ms)
    sl = {"EQ": eq, "CASH": cash}
    return M.run_portfolio(ms, lambda t: {k: v for k, v in {"EQ": c * D.w(t), "CASH": 1 - c * D.w(t)}.items() if v != 0}, sl)


def rolling(ms_all, flags, eq, mf, cash, n):
    tally, rows = {"confirmed": 0, "uncertain": 0, "rejected": 0}, []
    for i in range(len(ms_all) - n + 1):
        ms = ms_all[i:i + n]
        x4, b, _ = portfolios(ms, flags, eq, mf, cash)
        bs = bs_series(ms, flags, eq, cash)
        d1, d2, d3, v, dc, dm = judge(x4, b, bs, ms)
        tally[v] += 1
        rows.append({"start": ms[0], "v": v, "D1": d1, "D2": d2, "D3": d3, "dCagr": round(dc, 4), "dMdd": round(dm, 4),
                     "turb": sum(1 for t in ms if h(flags, t) < 1)})
    return tally, rows


def main():
    out = {}
    # 1. 复现 X4
    MF_MS = M.months("1987-01", M.MF_END)
    x4, b, c2 = portfolios(MF_MS, FLAG_KF, D.MKT, D.sleeves["MF"], RF)
    out["x4_reproduce"] = {"X4": st(x4, MF_MS, RF), "B": st(b, MF_MS, RF), "C2": st(c2, MF_MS, RF),
                           "ref": json.loads((HERE.parent / "vol-defense-frontier-2026-12-06/results.json").read_text())["explore"]["X4"]}

    # 2. 信号对比
    both = [m for m in sorted(FLAG_ETF) if m in FLAG_KF]
    a = sum(1 for m in both if FLAG_ETF[m] and FLAG_KF[m])
    e_only = [m for m in both if FLAG_ETF[m] and not FLAG_KF[m]]
    k_only = [m for m in both if FLAG_KF[m] and not FLAG_ETF[m]]
    dk = [TURB_KF[m] for m in both]
    de = [TURB_ETF[m] for m in both]
    dboth = sorted(set(TURB_KF) & set(TURB_ETF))
    out["signal"] = {
        "window": [both[0], both[-1]], "n": len(both), "agree": sum(1 for m in both if FLAG_ETF[m] == FLAG_KF[m]),
        "bothOn": a, "etfOnly": e_only, "kfOnly": k_only,
        "kfOn": sum(FLAG_KF[m] for m in both), "etfOn": sum(FLAG_ETF[m] for m in both),
        "corr_d_signalWindow": round(float(np.corrcoef(dk, de)[0, 1]), 4),
        "corr_d_2009": round(float(np.corrcoef([TURB_KF[m] for m in dboth], [TURB_ETF[m] for m in dboth])[0, 1]), 4),
        "etfFlagsFrom": min(FLAG_ETF), "etfOnMonths": [m for m in sorted(FLAG_ETF) if FLAG_ETF[m]],
        "kfOnMonths2018": [m for m in sorted(FLAG_KF) if FLAG_KF[m] and m >= "2018-12"],
        "etfShareAll": round(sum(FLAG_ETF.values()) / len(FLAG_ETF), 4),
        "latestEtf": {m: {"d": round(TURB_ETF[m], 4), "on": FLAG_ETF[m]} for m in sorted(FLAG_ETF)[-12:]},
    }
    # 参考：若 ETF 版的扩张分位只要 60 个 d（只描述，不用于规则）
    f60 = C.turb_flags(TURB_ETF, min_n=60)
    b60 = [m for m in sorted(f60) if m in FLAG_KF]
    out["signal"]["min60_reference"] = {"window": [b60[0], b60[-1]], "n": len(b60),
                                        "agree": sum(1 for m in b60 if f60[m] == FLAG_KF[m])}

    # 3. 管理期货对比
    def mfcmp(ms, live):
        aq = [D.sleeves["MF"][m] for m in ms]
        lv = [live[m] for m in ms]
        return {"window": [ms[0], ms[-1]], "n": len(ms), "corr": round(float(np.corrcoef(aq, lv)[0, 1]), 4),
                "aqrCagr": round(M.cagr(aq), 4), "liveCagr": round(M.cagr(lv), 4),
                "aqrVol": round(float(np.std(aq, ddof=1) * math.sqrt(12)), 4),
                "liveVol": round(float(np.std(lv, ddof=1) * math.sqrt(12)), 4),
                "meanAbsDiffMonthly": round(float(np.mean(np.abs(np.array(aq) - np.array(lv)))), 4)}
    W_MF = M.months("2021-01", M.MF_END)
    out["mf"] = {"DBMF_KMLM": mfcmp(W_MF, MF_LIVE),
                 "DBMF_only": mfcmp(M.months("2019-06", M.MF_END), ETF["DBMF"]),
                 "turbMonthsOnly": None}
    tm = [t for t in W_MF if h(FLAG_ETF, t) < 1]
    if tm:
        out["mf"]["turbMonthsOnly"] = {"n": len(tm), "aqrMean": round(float(np.mean([D.sleeves["MF"][t] for t in tm])), 4),
                                       "liveMean": round(float(np.mean([MF_LIVE[t] for t in tm])), 4)}

    # 4. 组合层逐项替换
    W = M.months("2021-01", M.MF_END)          # 所有组件都有：KF 到 2026-09、AQR 到 2026-05、KMLM 2021-01 起
    W_SIG = M.months("2019-01", M.MF_END)       # 只换信号：ETF 信号 2018-12 起
    W_LIVE = M.months("2021-01", "2026-10")     # 全换实盘口径（档位到 2026-09 信号月）
    variants = {
        "orig_W": (W, FLAG_KF, D.MKT, D.sleeves["MF"], RF, RF),
        "sigSwap_W": (W, FLAG_ETF, D.MKT, D.sleeves["MF"], RF, RF),
        "mfSwap_W": (W, FLAG_KF, D.MKT, MF_LIVE, RF, RF),
        "live_W": (W, FLAG_ETF, ETF["SPY"], MF_LIVE, ETF["BIL"], ETF["BIL"]),
        "orig_WSIG": (W_SIG, FLAG_KF, D.MKT, D.sleeves["MF"], RF, RF),
        "sigSwap_WSIG": (W_SIG, FLAG_ETF, D.MKT, D.sleeves["MF"], RF, RF),
        "live_WLIVE": (W_LIVE, FLAG_ETF, ETF["SPY"], MF_LIVE, ETF["BIL"], ETF["BIL"]),
    }
    out["portfolio"] = {}
    for k, (ms, fl, eq, mf, cash, rf) in variants.items():
        x4, b, c2 = portfolios(ms, fl, eq, mf, cash)
        hold = {t: eq[t] for t in ms}
        out["portfolio"][k] = {"window": [ms[0], ms[-1]], "turbMonths": sum(1 for t in ms if h(fl, t) < 1),
                               "X4": st(x4, ms, rf), "B": st(b, ms, rf), "C2": st(c2, ms, rf), "H": st(hold, ms, rf)}
    x_o, _, _ = portfolios(W, FLAG_KF, D.MKT, D.sleeves["MF"], RF)
    x_l, _, _ = portfolios(W, FLAG_ETF, ETF["SPY"], MF_LIVE, ETF["BIL"])
    out["portfolio"]["live_vs_orig_W_corr"] = round(float(np.corrcoef([x_o[t] for t in W], [x_l[t] for t in W])[0, 1]), 4)
    out["portfolio"]["live_vs_orig_W_meanAbsDiff"] = round(float(np.mean([abs(x_o[t] - x_l[t]) for t in W])), 5)

    # 5. 预期分布
    out["rolling"] = {}
    for n in (36, 60):
        tally, rows = rolling(MF_MS, FLAG_KF, D.MKT, D.sleeves["MF"], RF, n)
        out["rolling"][f"orig_{n}"] = {"window": [MF_MS[0], MF_MS[-1]], "starts": len(rows), "tally": tally,
                                       "d1": sum(r["D1"] for r in rows), "d2": sum(r["D2"] for r in rows),
                                       "d3": sum(r["D3"] for r in rows), "noTurb": sum(r["turb"] == 0 for r in rows),
                                       "medianDCagr": float(np.median([r["dCagr"] for r in rows])),
                                       "medianDMdd": float(np.median([r["dMdd"] for r in rows])),
                                       "rejectedStarts": [r["start"] for r in rows if r["v"] == "rejected"][:80],
                                       "confirmedStarts": [r["start"] for r in rows if r["v"] == "confirmed"][:120]}
        # 1999 年以后（板块 ETF 时代，仍用 KF/AQR 口径）
        sub = [r for r in rows if r["start"] >= "1999-01"]
        t2 = {"confirmed": 0, "uncertain": 0, "rejected": 0}
        for r in sub:
            t2[r["v"]] += 1
        out["rolling"][f"orig_{n}"]["since1999"] = {"starts": len(sub), "tally": t2}
        tally, rows = rolling(W_LIVE, FLAG_ETF, ETF["SPY"], MF_LIVE, ETF["BIL"], n) if len(W_LIVE) >= n else ({}, [])
        out["rolling"][f"live_{n}"] = {"window": [W_LIVE[0], W_LIVE[-1]], "starts": len(rows), "tally": tally,
                                       "rows": rows}
    # 两次判定合起来：满 36 个月确认 / 不成立即为结局；不确定的看满 60 个月（仍不满足则「部分成立」）
    for tag, ms_all, fl, eq, mf, cash in (("orig", MF_MS, FLAG_KF, D.MKT, D.sleeves["MF"], RF),):
        _, r36 = rolling(ms_all, fl, eq, mf, cash, 36)
        _, r60 = rolling(ms_all, fl, eq, mf, cash, 60)
        v60 = {r["start"]: r["v"] for r in r60}
        path = {"confirmed": 0, "rejected": 0, "partial": 0}
        for r in r36:
            if r["start"] not in v60:
                continue
            v = r["v"] if r["v"] != "uncertain" else {"uncertain": "partial"}.get(v60[r["start"]], v60[r["start"]])
            path[v] += 1
        sub = {"confirmed": 0, "rejected": 0, "partial": 0}
        for r in r36:
            if r["start"] not in v60 or r["start"] < "1999-01":
                continue
            v = r["v"] if r["v"] != "uncertain" else {"uncertain": "partial"}.get(v60[r["start"]], v60[r["start"]])
            sub[v] += 1
        out["rolling"][f"{tag}_path"] = {"starts": sum(path.values()), "tally": path, "since1999": sub}
    (HERE / "overlap.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({k: out[k] for k in ("x4_reproduce", "mf")}, ensure_ascii=False, indent=1))
    s = dict(out["signal"])
    print(json.dumps(s, ensure_ascii=False))
    for k, v in out["portfolio"].items():
        print(k, json.dumps(v, ensure_ascii=False))
    for k, v in out["rolling"].items():
        print(k, json.dumps({kk: vv for kk, vv in v.items() if kk not in ("rows",)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
