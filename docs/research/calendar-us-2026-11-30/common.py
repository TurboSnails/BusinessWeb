#!/usr/bin/env python3
"""L-079 取数与定义（预注册时冻结；只读已入库数据、核对 SHA，不计算任何候选收益）。

- 主窗口：Ken French 月度 Mkt−RF + RF（`trend-1871-2026-11-26/inputs/ff-factors.json`），
  v2.2 档位 pageFinal（`robustness-2026-11-25/inputs.json`，收益月 t 用信号月 t−1）。
- 独立段 I-a：席勒月度 P、D（`data-raw/sp500-backtest/shiller.csv`），r_t = (P_t + D_t/12)/P_{t−1} − 1；
  现金 = (0.886 × CP_t − 0.4)/1200（NBER m13002，`trend-1871-2026-11-26/inputs/cp.json`，L-027 同口径）。
- 独立段 I-b：Ken French 月度（同主窗口文件）1926-07 至 1972-12。
- 日度（只探索）：Ken French 日度市场因子（`daily-recheck-2026-11-28/inputs/raw/F-F_Research_Data_Factors_daily_CSV.zip`）。
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"

P = {
    "ff": R / "trend-1871-2026-11-26/inputs/ff-factors.json",
    "tiers": R / "robustness-2026-11-25/inputs.json",
    "shiller": ROOT / "data-raw/sp500-backtest/shiller.csv",
    "cp": R / "trend-1871-2026-11-26/inputs/cp.json",
    "ffd": R / "daily-recheck-2026-11-28/inputs/raw/F-F_Research_Data_Factors_daily_CSV.zip",
}
SHA = {
    "ff": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "tiers": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "shiller": "b2f1189b5185e898f81c98297d32b56db109d8b85a85723f244099d6daca5452",
    "cp": "cf1625948843bc959524aede64a69004fb28bc9307ed49a5c785e7f111584819",
    "ffd": "96c23b88e651cbfff3740a53f8225e59ee39893371e96385a1d8125ec2cd9c89",
}

SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
LADDER = [0.30, 0.50, 0.70, 0.85, 1.00]
SUMMER = frozenset({5, 6, 7, 8, 9, 10})
WINTER = frozenset({11, 12, 1, 2, 3, 4})

MAIN = ("1973-02", "2026-09")
HALF1, HALF2 = ("1973-02", "1999-11"), ("1999-12", "2026-09")
IA, IB = ("1871-02", "1926-06"), ("1926-07", "1972-12")
INDEP = ("1871-02", "1972-12")
POSTPUB = ("1999-01", "2026-09")
POST2010 = ("2010-01", "2026-09")
CRISIS_TH = -0.15
CLOSURE_1914 = {"1914-09", "1914-10", "1914-11", "1914-12"}  # 权重冻结为 1914-08 的目标


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def months(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


def mon(t):
    return int(t[5:7])


def down1(w):
    i = LADDER.index(w)
    return LADDER[max(0, i - 1)]


def up1(w):
    i = LADDER.index(w)
    return LADDER[min(len(LADDER) - 1, i + 1)]


def check_sha():
    for k, h in SHA.items():
        got = sha256(P[k])
        if got != h:
            stop(f"{P[k]} SHA {got} ≠ {h}")


def load_main():
    """返回 (MKT, RF, TIER)：月度小数收益与信号月档位。"""
    ff = json.loads(P["ff"].read_text())
    MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
    RF = {m: rf / 100 for m, x, rf in ff["rows"]}
    TIER = {r["d"]: r["pageFinal"] for r in json.loads(P["tiers"].read_text())["realtime"]}
    for t in months(*MAIN):
        if t not in MKT or add_month(t, -1) not in TIER:
            stop(f"主窗口缺 {t}")
    return MKT, RF, TIER


def load_indep():
    """返回 (MKT_I, CASH_I)：1871-02 至 1972-12 的大盘与现金月收益（I-a 席勒月均价口径，I-b Ken French 月末口径）。"""
    rows = {}
    with open(P["shiller"], newline="") as f:
        for rec in csv.DictReader(f):
            rows[rec["date"]] = rec
    cp = dict(json.loads(P["cp"].read_text())["rows"])
    MKT_I, CASH_I = {}, {}
    for t in months(*IA):
        p0, p1 = float(rows[add_month(t, -1)]["P"]), float(rows[t]["P"])
        d1 = float(rows[t]["D"])
        MKT_I[t] = (p1 + d1 / 12) / p0 - 1
        CASH_I[t] = (0.886 * cp[t] - 0.4) / 1200
    MKT, RF, _ = load_main()
    for t in months(*IB):
        MKT_I[t], CASH_I[t] = MKT[t], RF[t]
    if len(MKT_I) != 1223:
        stop(f"独立段月数 {len(MKT_I)}")
    return MKT_I, CASH_I


def load_daily():
    """返回 [(YYYYMMDD, Mkt 日收益小数, RF 日收益小数)]，1926-07-01 至 2026-09-30。"""
    with zipfile.ZipFile(P["ffd"]) as z:
        name = [n for n in z.namelist() if n.lower().endswith(".csv")][0]
        text = z.read(name).decode("latin-1")
    out = []
    for line in io.StringIO(text):
        parts = [x.strip() for x in line.split(",")]
        if len(parts) >= 5 and parts[0].isdigit() and len(parts[0]) == 8:
            mrf, rf = float(parts[1]) / 100, float(parts[4]) / 100
            out.append((parts[0], mrf + rf, rf))
    return out


def crisis_segments(series, ms, th=CRISIS_TH):
    """按持有大盘的月末净值（起点 1）划危机段：从一个高点起回撤首次 ≤ th 记为一段，谷底取重回该高点之前（或窗口末）的最低点。

    返回 [(高点月或 None 表示窗口起点之前, 谷底月)]；段内收益月 = 高点后一月 … 谷底月。
    """
    V, idx = [1.0], [None]
    for t in ms:
        V.append(V[-1] * (1 + series[t]))
        idx.append(t)
    segs, i, n = [], 0, len(V)
    pk = 0
    while i < n - 1:
        i += 1
        if V[i] >= V[pk]:
            pk = i
            continue
        if V[i] / V[pk] - 1 <= th:
            j, tr = i, i
            while j < n and V[j] < V[pk]:
                if V[j] < V[tr]:
                    tr = j
                j += 1
            segs.append((idx[pk], idx[tr]))
            if j >= n:
                break
            pk, i = j, j
    return segs


if __name__ == "__main__":
    check_sha()
    MKT, RF, TIER = load_main()
    MI, CI = load_indep()
    D = load_daily()
    print(json.dumps({"main_months": len(months(*MAIN)), "indep_months": len(MI), "daily_rows": len(D),
                      "daily_first": D[0][0], "daily_last": D[-1][0]}, ensure_ascii=False))
