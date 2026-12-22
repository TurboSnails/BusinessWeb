"""做 T 账本手工用例（费用 0）：价格 10 → 12 卖 → 11 接 → 段末 11；以及卖后一路涨、涨停接不回、没有信号。"""
from types import SimpleNamespace as N
import numpy as np
import run_mid

T = 130


def make(path, buy=None):
    o = np.asarray(path, float)[:, None]
    P = N(close_adj=o, close_limit_up=np.zeros((T, 1), bool))
    return N(o=o, P=P, close_ff=o, high=o, buy=np.ones((T, 1), bool) if buy is None else buy, sell=np.ones((T, 1), bool),
             next_sell=np.arange(T + 1)[:, None], rb=np.zeros(T), rs=np.zeros(T), slip=np.zeros((T, 1)))


def sig(*days):
    x = np.zeros(T, bool); x[list(days)] = True
    return x


p = np.full(T, 11.0); p[:11] = 10; p[11:21] = 12
r = run_mid.simulate(make(p), 0, 1, sig(14), sig(24))
assert abs(r["ex"] - (12 - 11) / 10 / 3) < 1e-9 and r["closed"] == 1 and not r["never_back"]
up = np.linspace(10, 23, T)
r = run_mid.simulate(make(up), 0, 1, sig(14), sig())           # 一直涨：20 日超时强制接回，必亏
assert r["ex"] < 0 and r["closed"] == 1
b = np.ones((T, 1), bool); b[20:] = False
r = run_mid.simulate(make(up, b), 0, 1, sig(14, 30, 40), sig(24))  # 接不回：不得再次卖出
assert r["n_t"] == 1 and r["never_back"]
r = run_mid.simulate(make(up), 0, 1, sig(), sig())
assert abs(r["ex"]) < 1e-12 and abs(r["ex_same"]) < 1e-12 and r["n_t"] == 0
print("做 T 账本 4 例通过")
