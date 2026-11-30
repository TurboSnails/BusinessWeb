#!/usr/bin/env python3
"""L-089 共用：Yahoo 复权月末价 → 拼接后的总收益指数、动量读数、金丝雀信号；v2.2 档位与大盘 / 现金沿用 L-077 口径。

- 资产 A 在收益月 m 的月收益 = 拼接链 [A, 代理 1, 代理 2 …] 中第一个在 m−1、m 两个月末都有价格的来源的
  P(m)/P(m−1) − 1（ETF 上市当月只提供月末价，下一个月起用 ETF 自身收益）。GLD 上市前用黄金现货月末价环比
  − 0.40%/12（`research-py/data/processed/gold_daily.csv`，与 L-077 同一文件）。BIL（现金）= Ken French RF。
- 动量在**信号月 m 的月末**读数，收益月 t 用 m = t − 1（晚一期检验用 t − 2）：
  13612W = 12·r1 + 4·r3 + 2·r6 + r12（Keller 原文写成 /4，不影响正负与排序）；13612U = (r1 + r3 + r6 + r12)/4；
  SMA12 = TR(m) / mean(TR(m−12 … m)) − 1；R12 = TR(m)/TR(m−12) − 1；SMA10 破位 = TR(m) < mean(TR(m−9 … m))。
- 只用 Yahoo 公开数据与已入库数据；不写任何 AQR 序列（本研究不用管理期货）。
"""
from __future__ import annotations

import csv
import hashlib
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
sys.path.insert(0, str(R / "strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402

MAIN_REPO = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
if not M.P["aqr"].exists():
    M.P["aqr"] = MAIN_REPO / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx"

YF_PATH = HERE / "inputs/yahoo_monthly.json"
GOLD_PATH = ROOT / "research-py/data/processed/gold_daily.csv"
GOLD_SHA = "e74e29f6e98c3dddc81601c151a62ce4cdea805771365a96be348376b5bdecee"
GOLD_FEE = 0.0040

# 拼接链（左边优先）。代理均为同一指数或最接近的指数型共同基金（SPEC 第 1 节）。
CHAIN = {
    "SPY": ["SPY", "VFINX"], "QQQ": ["QQQ", "^NDX"], "IWM": ["IWM", "NAESX"], "VGK": ["VGK", "VEURX"],
    "EWJ": ["EWJ"], "VWO": ["VWO", "VEIEX"], "VEA": ["VEA", "EFA", "VTMGX"], "EFA": ["EFA", "VTMGX"],
    "EEM": ["EEM", "VEIEX"], "VEU": ["VEU", "VGTSX"], "VNQ": ["VNQ", "VGSIX"], "DBC": ["DBC", "PCRIX"],
    "GSG": ["GSG", "PCRIX"], "GLD": ["GLD", "GOLDSPOT"], "TLT": ["TLT", "VUSTX"], "IEF": ["IEF", "VFITX"],
    "SHY": ["SHY", "VFISX"], "LQD": ["LQD", "VWESX"], "HYG": ["HYG", "VWEHX"], "BND": ["BND", "VBMFX"],
    "AGG": ["AGG", "VBMFX"], "TIP": ["TIP", "VIPSX"],
}
CANARY_DAA = ["VWO", "BND"]


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def _src_returns(yf):
    out = {}
    for tk, s in yf["series"].items():
        px = {m: p for m, p, _ in s["rows"]}
        out[tk] = {m: px[m] / px[M.add_month(m, -1)] - 1 for m in px if M.add_month(m, -1) in px}
    if sha(GOLD_PATH) != GOLD_SHA:
        M.stop("gold_daily.csv SHA 不符")
    last = {}
    with open(GOLD_PATH, newline="") as f:
        for rec in csv.DictReader(f):
            last[rec["date"][:7]] = float(rec["price"])
    gm = sorted(last)
    out["GOLDSPOT"] = {b: last[b] / last[a] - 1 - GOLD_FEE / 12 for a, b in zip(gm, gm[1:]) if M.add_month(a, 1) == b}
    return out


class Assets:
    """拼接后的月收益 RET[A][m]、总收益指数 TR[A][m]（各资产从链上最早可得月份起）与动量读数。"""

    def __init__(self, RF, end=M.END):
        yf = json.loads(YF_PATH.read_text())
        self.yf_meta = {"fetched": yf["fetched"], "sha": sha(YF_PATH)}
        src = _src_returns(yf)
        self.src = src
        self.RET, self.TR, self.SOURCE = {}, {}, {}
        for a, chain in CHAIN.items():
            ms = sorted(set().union(*[src[c].keys() for c in chain]))
            ms = [m for m in ms if m <= end]
            r, used = {}, {}
            for m in M.months(ms[0], ms[-1]):
                for c in chain:
                    if m in src[c]:
                        r[m] = src[c][m]
                        used[m] = c
                        break
                else:
                    M.stop(f"{a} {m} 拼接链断档")
            self._index(a, r)
            self.SOURCE[a] = used
        bil = {m: RF[m] for m in M.months("1926-07", end)}
        self._index("BIL", bil)

    def _index(self, a, r):
        ms = sorted(r)
        tr, v = {M.add_month(ms[0], -1): 1.0}, 1.0
        for m in ms:
            v *= 1 + r[m]
            tr[m] = v
        self.RET[a], self.TR[a] = r, tr

    def has(self, a, m, back):
        return all(M.add_month(m, -k) in self.TR[a] for k in range(back + 1))

    def rk(self, a, m, k):
        return self.TR[a][m] / self.TR[a][M.add_month(m, -k)] - 1

    def m13612w(self, a, m):
        return 12 * self.rk(a, m, 1) + 4 * self.rk(a, m, 3) + 2 * self.rk(a, m, 6) + self.rk(a, m, 12)

    def m13612u(self, a, m):
        return (self.rk(a, m, 1) + self.rk(a, m, 3) + self.rk(a, m, 6) + self.rk(a, m, 12)) / 4

    def sma12(self, a, m):
        win = [self.TR[a][M.add_month(m, -k)] for k in range(13)]
        return self.TR[a][m] / (sum(win) / 13) - 1

    def r12(self, a, m):
        return self.rk(a, m, 12)

    def below_sma10(self, a, m):
        win = [self.TR[a][M.add_month(m, -k)] for k in range(10)]
        return self.TR[a][m] < sum(win) / 10


def canary_bad(A, m, assets=CANARY_DAA, mom="13612w"):
    """信号月 m 的「坏」金丝雀个数 b（动量 < 0；HAA 写法用 ≤ 0 时另传）。"""
    f = A.m13612w if mom == "13612w" else A.m13612u
    return sum(1 for a in assets if f(a, m) < 0)


def load():
    D = M.load()
    A = Assets(D.RF)
    return D, A
