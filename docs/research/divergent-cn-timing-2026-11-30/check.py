"""L-075 第二实现（Python，向量化，独立于 run.mjs 的拼接与记账代码）：只核对 SPEC 第 7 节列出的主数字。

    research-py/.venv/bin/python docs/research/divergent-cn-timing-2026-11-30/check.py

读 SPEC.md 写定的同一批冻结输入，自己拼 H00300 / 000300 序列与成交额，算 C1、C2、R1、B100、Bavg 的主窗口
夏普 / 最大回撤 / 平均仓位 / 波动比 / 大跌段损失比与循环平移 p，再与 results.json 逐项比较（相对误差 ≤ 1e-9）。
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CASH = 0.015 / 252
MAIN = ("2006-02-06", "2023-10-31")


def load_series():
    clean = json.loads((ROOT / "docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json").read_text())["series"]
    l018 = json.loads((ROOT / "docs/research/etf-volume-2026-11-25/inputs.json").read_text())

    def stitch(code, group):
        a = pd.Series({d: c for d, c in clean[code]})
        rows = [r for r in l018[group][code]["rows"] if "2010-12-31" < r[0] <= "2026-11-25" and not r[0].endswith("-01-01")]
        b = pd.Series({r[0]: r[1] for r in rows})
        return pd.concat([a, b])

    h = stitch("H00300", "targets")
    p = stitch("000300", "timing")
    amt_rows = [r for r in l018["timing"]["000300"]["rows"] if not r[0].endswith("-01-01") and r[0] <= "2026-11-25"]
    amt = pd.Series({r[0]: r[2] for r in amt_rows})
    return h, p, amt


def main():
    h, p, amt = load_series()
    cal = h.index
    R = h.pct_change().fillna(0.0).to_numpy()
    n = len(cal)
    # 信号（t 日信息）
    ld = json.loads((HERE / "ld-series.json").read_text())["rows"]
    LD = pd.Series({d: v for d, v, _ in ld}).reindex(cal)
    trig = (LD >= 0.05).fillna(False).to_numpy()
    mom = (h / h.shift(250) - 1 < 0).fillna(False).to_numpy()
    ma20 = amt.rolling(20).mean()
    base = amt.shift(20).rolling(250).mean()
    heat = ((ma20 / base).reindex(cal).ffill() >= 2).to_numpy()
    # 仓位（作用日 s）
    eK = np.ones(n)
    for t in np.flatnonzero(trig):
        eK[t + 2:min(n, t + 22)] = 0.5
    aM = np.r_[False, False, mom[:-2]]
    aH = np.r_[False, False, heat[:-2]]
    aK = eK < 1
    C1 = np.where(aK | aM | aH, 0.5, 1.0)
    C2 = 1 - 0.25 * (aK.astype(int) + aM.astype(int) + aH.astype(int))
    i0, i1 = cal.get_loc(MAIN[0]), cal.get_loc(MAIN[1])
    eps = json.loads((ROOT / "docs/research/lowvol-core-cn-2026-11-28/counts.json").read_text())["series"]["H00300"]["zigzag20"]
    eps = [(e["peak"], min(e["trough"], MAIN[1])) for e in eps if MAIN[0] <= e["peak"] <= MAIN[1]]

    def run(e, cost=0.001):
        ew = e[i0:i1 + 1]
        prev = e[i0 - 1:i1]
        r = ew * R[i0:i1 + 1] + (1 - ew) * CASH - cost * np.abs(ew - prev)
        return r, ew.mean()

    def st(r):
        nav = np.cumprod(1 + r)
        mdd = (nav / np.maximum.accumulate(nav) - 1).min()
        return {"sharpe": (r - CASH).mean() / r.std(ddof=1) * np.sqrt(252), "mdd": mdd, "sigma": r.std(ddof=1) * np.sqrt(252)}

    def seg(r, a, b):
        ia, ib = cal.get_loc(a) - i0, cal.get_loc(b) - i0
        return np.prod(1 + r[ia + 1:ib + 1]) - 1

    def placebo(e):
        E = e[i0:i1 + 1]
        Rw = R[i0:i1 + 1]
        N = len(E)

        def sh(k):
            Ek = np.roll(E, k)
            r = Ek * Rw + (1 - Ek) * CASH - 0.001 * np.abs(Ek - np.roll(Ek, 1))
            return (r - CASH).mean() / r.std(ddof=1) * np.sqrt(252)
        s0 = sh(0)
        vals = np.array([sh(k) for k in range(250, N - 250 + 1, 20)])
        return (1 + (vals >= s0).sum()) / (len(vals) + 1)

    out = {}
    b100, _ = run(np.ones(n), 0)
    for name, e in (("C1", C1), ("C2", C2), ("R1", eK)):
        r, w = run(e)
        bavg = w * R[i0:i1 + 1] + (1 - w) * CASH
        S, Sa = st(r), st(bavg)
        L = sum(np.log(1 + seg(r, a, b)) for a, b in eps) / sum(np.log(1 + seg(bavg, a, b)) for a, b in eps)
        out[name] = {"w": w, "sharpe": S["sharpe"], "mdd": S["mdd"], "mddBavg": Sa["mdd"], "sigmaRatio": S["sigma"] / Sa["sigma"], "L": L}
        if name != "R1":
            out[name]["p"] = placebo(e)
    out["B100"] = {"sharpe": st(b100)["sharpe"], "mdd": st(b100)["mdd"]}

    res = json.loads((HERE / "results.json").read_text())
    main_ = {
        "C1": res["confirm"]["C1"], "C2": res["confirm"]["C2"],
    }
    comp = []
    for k in ("C1", "C2"):
        s = main_[k]["summary"]
        comp += [(f"{k}.w", out[k]["w"], s["w"]), (f"{k}.sharpe", out[k]["sharpe"], s["C"]["sharpe"]), (f"{k}.mdd", out[k]["mdd"], s["C"]["mdd"]),
                 (f"{k}.mddBavg", out[k]["mddBavg"], s["Bavg"]["mdd"]), (f"{k}.sigmaRatio", out[k]["sigmaRatio"], s["sigmaRatio"]),
                 (f"{k}.L", out[k]["L"], main_[k]["lossRatio"]), (f"{k}.p", out[k]["p"], main_[k]["placebo"]["p"])]
    r1 = res["refs"]["R1"]
    comp += [("R1.w", out["R1"]["w"], r1["summary"]["w"]), ("R1.sharpe", out["R1"]["sharpe"], r1["summary"]["C"]["sharpe"]),
             ("R1.mdd", out["R1"]["mdd"], r1["summary"]["C"]["mdd"]), ("R1.L", out["R1"]["L"], r1["lossRatio"]),
             ("B100.sharpe", out["B100"]["sharpe"], main_["C1"]["summary"]["B100"]["sharpe"]), ("B100.mdd", out["B100"]["mdd"], main_["C1"]["summary"]["B100"]["mdd"])]
    worst = 0.0
    for name, a, b in comp:
        d = abs(a - b) / max(1e-12, abs(b))
        worst = max(worst, d)
        print(f"{name:16s} 第二实现 {a: .10f}  主实现 {b: .10f}  相对差 {d:.1e}")
    print("项目数", len(comp), "最大相对差", f"{worst:.1e}")
    assert worst <= 1e-9, "第二实现与主实现不一致"
    (HERE / "check-results.json").write_text(json.dumps({"items": len(comp), "maxRelDiff": worst, "values": {n: a for n, a, _ in comp}}, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
