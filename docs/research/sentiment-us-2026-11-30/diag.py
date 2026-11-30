#!/usr/bin/env python3
"""L-097 冻结前诊断（不含任何收益）：

1. 用全样本主成分复现 Baker-Wurgler 公布的 SENT（只核对构造是否照 README 做对，相关系数）。
2. 递归情绪指数 S_rec 与递归分位 pct 的可得月份、载荷变化。
3. C1（pct ≥ 0.80）、C2（pct ≤ 0.20）信号月数与连续段（信号月口径），以及换算成收益月（t = 信号月 + 2）后
   落在主窗口 1975-08 至 2026-02 的月数。
4. 与 L-074 主信号 S、L-078 R1 回补月、L-080 C1 补满月的重合（收益月口径）。
5. AAII（站内已展示）、密歇根 ICS 的可得月份与探索阈值的信号月数。

用法：research-py/.venv/bin/python -I docs/research/sentiment-us-2026-11-30/diag.py → diag.json
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parents[0]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(R / "strategy-optimize-r2-2026-11-30"))
sys.path.insert(0, str(R / "option-sentiment-us-2026-11-30"))
import numpy as np  # noqa: E402

import sentcommon as C  # noqa: E402

add = C.add_month


def months(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add(d, 1)
    return out


MAIN = months("1975-08", "2026-02")


def runs(sig_true):
    ms = sorted(sig_true)
    out = []
    for m in ms:
        if out and add(out[-1][1], 1) == m:
            out[-1][1] = m
        else:
            out.append([m, m])
    return out


def overlap(a, b):
    a, b = set(a), set(b)
    inter = a & b
    return {"nA": len(a), "nB": len(b), "both": len(inter),
            "shareOfA": len(inter) / len(a) if a else None, "shareOfB": len(inter) / len(b) if b else None,
            "jaccard": len(inter) / len(a | b) if a | b else None}


def main():
    X = C.bw_proxies()
    fs, v, share = C.full_sample_sent(X)
    pub = C.published("SENT")
    com = [m for m in sorted(fs) if m in pub]
    corr_full = float(np.corrcoef([fs[m] for m in com], [pub[m] for m in com])[0, 1])

    rec = C.recursive_sent(X)
    S, P = rec["S"], rec["pct"]
    sm = sorted(S)
    corr_rec = float(np.corrcoef([S[m] for m in sm], [pub[m] for m in sm])[0, 1])
    orth = C.published("SENT_ORTH")
    om = [m for m in sm if m in orth]
    corr_orth = float(np.corrcoef([S[m] for m in om], [orth[m] for m in om])[0, 1])

    hi = [m for m in sm if P[m] >= 0.80]
    lo = [m for m in sm if P[m] <= 0.20]
    hi_ret = [add(m, 2) for m in hi if add(m, 2) in MAIN]
    lo_ret = [add(m, 2) for m in lo if add(m, 2) in MAIN]

    def by_decade(ms):
        out = {}
        for m in ms:
            k = m[:3] + "0s"
            out[k] = out.get(k, 0) + 1
        return out

    # 旧信号（收益月口径）
    import r2common as R2
    import signals as SG
    D, XX = R2.load()
    win = R2.window_set(XX["S"], 1, 6)
    l078_r1 = [t for t in MAIN if t in win and XX["T"][add(t, -1)]]
    l074_s_ret = [add(s, k) for s in XX["S"] for k in range(1, 7) if add(s, k) in MAIN]
    G = SG.build()
    l080 = sorted({add(s, k) for s, ok in G["HI"].items() if ok for k in range(1, 4)} & set(MAIN))
    l080_neg = sorted({add(s, 1) for s, ok in G["NEG"].items() if ok} & set(MAIN))

    # AAII / 密歇根（探索）
    A = C.aaii_monthly()
    am = sorted(A)
    bear_p = C.pct_exp({m: A[m]["bear"] for m in am}, 60)
    spr_p = C.pct_exp({m: A[m]["spread"] for m in am}, 60)
    U = C.umich_monthly()
    up = C.pct_exp(U, C.MIN_N)
    aaii_bear90 = [m for m in sorted(bear_p) if bear_p[m] >= 0.90]
    corr_aaii = None
    cm = [m for m in am if m in S]
    if cm:
        corr_aaii = float(np.corrcoef([A[m]["spread"] for m in cm], [S[m] for m in cm])[0, 1])
    cu = [m for m in sm if m in U]
    corr_um = float(np.corrcoef([U[m] for m in cu], [S[m] for m in cu])[0, 1])

    out = {
        "note": "冻结前诊断，不含任何收益或收益相关统计",
        "reproduce": {"fullSampleCorrWithPublishedSENT": corr_full, "months": [com[0], com[-1], len(com)],
                      "fullSampleLoadings(pdnd,ripo,nipo,cefd,s)": v, "firstPCShare": share},
        "recursive": {"first": sm[0], "last": sm[-1], "n": len(sm), "corrWithPublishedSENT": corr_rec,
                      "corrWithPublishedSENT_ORTH": corr_orth,
                      "loadingsAt": {m: rec["load"][m] for m in ["1975-06", "1985-12", "1995-12", "2005-12", "2015-12", "2025-12"]}},
        "C1_hi80": {"signalMonths": len(hi), "share": len(hi) / len(sm), "runs": runs(hi), "byDecade": by_decade(hi),
                    "returnMonthsInMain": len(hi_ret)},
        "C2_lo20": {"signalMonths": len(lo), "share": len(lo) / len(sm), "runs": runs(lo), "byDecade": by_decade(lo),
                    "returnMonthsInMain": len(lo_ret)},
        "mainWindow": [MAIN[0], MAIN[-1], len(MAIN)],
        "overlapReturnMonths": {
            "C2_vs_L078_R1": overlap(lo_ret, l078_r1),
            "C2_vs_L074_S_window1to6": overlap(lo_ret, l074_s_ret),
            "C2_vs_L080_C1": overlap(lo_ret, l080),
            "C1_vs_L080_C1": overlap(hi_ret, l080),
            "C1_vs_L078_R1": overlap(hi_ret, l078_r1),
            "C1_vs_L080_NEG": overlap(hi_ret, l080_neg),
        },
        "explore": {
            "aaii": {"months": [am[0], am[-1], len(am)], "bear90SignalMonths": len(aaii_bear90),
                     "bear90Runs": runs(aaii_bear90), "spreadP90": sum(1 for m in spr_p if spr_p[m] >= 0.90),
                     "spreadP10": sum(1 for m in spr_p if spr_p[m] <= 0.10), "corrSpreadWithS_rec": corr_aaii},
            "umich": {"months": [min(U), max(U), len(U)], "p80": sum(1 for m in up if up[m] >= 0.80),
                      "p20": sum(1 for m in up if up[m] <= 0.20), "corrWithS_rec": corr_um},
        },
    }
    (HERE / "diag.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({k: out[k] for k in ["reproduce", "mainWindow"]}, ensure_ascii=False))
    print(json.dumps({k: {kk: vv for kk, vv in out[k].items() if kk != "runs"} for k in ["C1_hi80", "C2_lo20"]}, ensure_ascii=False))
    print(json.dumps(out["overlapReturnMonths"], ensure_ascii=False))
    print(json.dumps(out["recursive"], ensure_ascii=False)[:600])


if __name__ == "__main__":
    main()
