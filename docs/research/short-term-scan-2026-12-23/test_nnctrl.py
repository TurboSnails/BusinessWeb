"""nnctrl 自检。只用合成收益，或把真实收益在同一天内随机打乱后的数字；不输出任何真实信号的收益。
用法（research-py 目录）：.venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/test_nnctrl.py [synthetic|real|all] [打乱套数] [只跑第几组，如 0,1]
"""
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "short-term-theme-2026-12-23"), str(HERE.parents[2] / "research-py")]
import engine  # noqa: E402
from nnctrl import FEATS, NNControl  # noqa: E402


def hac_t(x, B):
    """x：天 × 套数（没有信号的天为 0 且另给 on）。逐套的 HAC t，同 engine.boot 的式子。"""
    v, on = x
    n, w = len(v), on.astype(float)[:, None]
    mu = v.sum(0) / w.sum()
    u = (v - mu * w) / w.mean()
    s = (u * u).mean(0)
    for q in range(1, B + 1):
        s = s + 2 * (1 - q / (B + 1)) * (u[q:] * u[:-q]).sum(0) / n
    return mu, mu / np.sqrt(np.maximum(s, 1e-18) / n)


def fake_engine(rng, T=260, N=500):
    """够 NNControl 用的小引擎：真实类的 legs 原样借用。"""
    E = engine.Engine.__new__(engine.Engine)
    codes = np.array([f"{600000 + i}" for i in range(N)])
    days = pd.bdate_range("2012-01-02", periods=T)
    cl = 10 * np.exp(np.cumsum(rng.normal(0, 0.02, (T, N)), 0))
    op = np.vstack([cl[:1], cl[:-1]]) * np.exp(rng.normal(0, 0.005, (T, N)))
    mcap = np.exp(rng.normal(22, 1, N))[None, :] * cl / 10
    adv = mcap * np.exp(rng.normal(-4, 0.7, (T, N)))
    elig = np.ones((T, N), bool)
    elig[:21] = False
    E.P = SimpleNamespace(mcap=mcap, adv=adv, elig=elig, days=days, codes=codes)
    E.days, E.codes, E.o, E.close_ff = days, codes, op, cl
    E.buy, E.sell = np.ones((T, N), bool), np.ones((T, N), bool)
    E.next_sell = np.vstack([np.repeat(np.arange(T)[:, None], N, 1), np.full((1, N), T)]).astype(np.int32)
    E.last, E.rb, E.rs, E.slip = T - 1, np.zeros(T), np.zeros(T), np.zeros((T, N))
    return E


def synthetic():
    rng = np.random.default_rng(7)
    E = fake_engine(rng)
    K = NNControl(E)
    t = np.repeat(np.arange(30, 200, 5), 4)
    j = np.concatenate([rng.choice(500, 4, replace=False) for _ in range(len(t) // 4)])
    # 1. 收益恰好是特征的线性 + 平方函数时，对照必须还原信号股自己的收益（差为 0）
    for d, pos, g in K.weights(t, j):
        X = np.stack([K.X[f][d] for f in FEATS], 1)
        for at, c, w, raw, *_ in g:
            z = np.clip((X - X[c].mean(0)) / X[c].std(0), -6, 6)
            y = 0.3 + z @ np.array([.1, -.2, .3, -.1, .2]) + (z * z) @ np.array([.02, .05, -.03, 0, .01]) + np.tanh(1.5 * z) @ np.array([0, .2, -.1, 0, .1])
            assert np.allclose(w @ y[c], y[j[pos[at]]], atol=1e-8)
            assert np.allclose(w.sum(1), 1) and np.allclose(raw.sum(1), 1)
            assert not np.isin(j[pos], c).any(), "信号股混进了候选"
    # 2. 改动 t 日之后的收盘价、t+2 之后的开盘价，不得改变权重；gap 只多用 t+1 开盘
    d0 = 100
    a = [(g[0][1].copy(), g[0][2].copy()) for d, _, g in K.weights(t[t == d0], j[t == d0], gap=True)][0]
    E.close_ff[d0 + 1:] *= rng.uniform(.5, 2, E.close_ff[d0 + 1:].shape)
    E.o[d0 + 2:] *= rng.uniform(.5, 2, E.o[d0 + 2:].shape)
    b = [(g[0][1], g[0][2]) for d, _, g in NNControl(E).weights(t[t == d0], j[t == d0], gap=True)][0]
    assert np.array_equal(a[0], b[0]) and np.allclose(a[1], b[1]), "用到了未来价格"
    # 3. 输入次序、逐笔不同持有天数不影响结果；cand 生效；买不进的候选记 0；尾部为空
    E = fake_engine(rng)
    K = NNControl(E)
    h = rng.integers(1, 6, len(t))
    r = K.control(t, j, h)
    p = rng.permutation(len(t))
    assert np.allclose(K.control(t[p], j[p], h[p])["ctrl"], r["ctrl"].to_numpy()[p])
    half = np.zeros(E.o.shape, bool)
    half[:, :250] = True
    assert (K.control(t, j, 3, cand=half)["pool"] <= 250).all()
    # 4. 候选很少：近邻只来自 cand，回归用全体，仍能还原；不足 10 只为空；回归样本少时退化不报错
    few = np.zeros(E.o.shape, bool)
    few[:, :25] = True
    ok = ~np.isin(j, np.arange(25))
    for d, pos, g in K.weights(t[ok], j[ok], cand=few):
        for at, c, w, raw, _, n in g:
            X = np.stack([K.X[f][d] for f in FEATS], 1)
            pool = np.setdiff1d(np.arange(500), j[ok][pos])
            z = (X - X[pool].mean(0)) / X[pool].std(0)
            y = 0.3 + z @ np.array([.1, -.2, .3, -.1, .2])
            assert n == 25 and set(np.unique(c[raw.any(0)])) <= set(range(25)) and ((raw > 0).sum(1) == 12).all()
            if np.abs(z).max() < 6:
                assert np.allclose(w @ y[c], y[j[ok][pos[at]]], atol=1e-8)
    few[:, 9:] = False
    assert K.control(t[ok], j[ok], 3, cand=few)["ctrl"].isna().all()
    few[:, :60] = True
    for n in (60, 20):
        small = np.zeros(E.o.shape, bool)
        small[:, :n] = True
        r2 = K.control(t, j, 3, cand=few, fit=small)
        assert r2["ctrl"].notna().all() and (np.allclose(r2["ctrl"], r2["ctrl_raw"]) == (n < 30))
    E.buy[:] = False
    assert np.allclose(K.control(t, j, 3)["ctrl"], 0)
    assert K.control([E.last - 5], [3], 3)["ctrl"].isna().all()
    print("合成单元测试通过")


def signal_masks(E, K):
    """只当作「位置」用的几组信号，定义从简。值 = (信号表, 是否用次日开盘涨跌幅, 候选限制)。"""
    P, T = E.P, len(E.days)
    lu = P.close_limit_up
    prev = np.vstack([np.zeros((1, lu.shape[1]), bool), lu[:-1]])
    fb = lu & ~prev & (P.open < E.up - 0.0049) & P.elig
    gap = np.vstack([E.o[1:] / E.close_ff[:-1] - 1, np.full((1, lu.shape[1]), np.nan)])
    pct = pd.DataFrame(np.where(P.elig, K.X["r5"], np.nan)).rank(axis=1, pct=True).to_numpy()
    r1 = np.where(P.elig, K.X["r1"], np.nan)
    down = np.nansum(r1, 1) / np.maximum(np.isfinite(r1).sum(1), 1) <= -0.02
    s = ((np.asarray(E.days) >= np.datetime64("2010-01-01")) & (np.arange(T) < E.last - 30))[:, None]
    t1, low = fb & (gap <= -0.02) & s, ~lu & (gap <= -0.02)
    return {"首板次日低开≥2%（像 T1），主对照": (t1, True, None, None),
            "同上，第二对照：昨天没涨停的": (t1, True, ~lu, ~lu),
            "同上，第二对照：没涨停且同样低开≥2%": (t1, True, low, ~lu),
            "同上，但不把低开当特征（错误用法）": (t1, False, None, None),
            "全部非一字首板": (fb & s, False, None, None),
            "大跌日的 5 日超跌一成（像 D、T4）": ((pct <= .1) & P.elig & down[:, None] & s, False, None, None)}


SQ = lambda v: v * np.abs(v)
SHAPES = {   # z 列序：市值、1 日、5 日、20 日涨幅、换手、次日开盘涨跌幅。单位百分点
    "没有任何效应": lambda z: 0 * z[:, 0],
    "直线": lambda z: -.15 * z[:, 0] - .25 * z[:, 1] - .20 * z[:, 2] - .10 * z[:, 3] - .20 * z[:, 4],
    "越极端越强": lambda z: -.05 * SQ(z[:, 1]) - .04 * SQ(z[:, 2]) - .1 * z[:, 0],
    "超过 2 倍才起": lambda z: -.4 * np.maximum(z[:, 1] - 2, 0) + .4 * np.maximum(-z[:, 2] - 2, 0),
    "很快饱和": lambda z: -.5 * np.tanh(2 * z[:, 1]) - .3 * np.tanh(2 * z[:, 2]) - .2 * np.tanh(2 * z[:, 4]),
    "阶梯": lambda z: -.5 * (z[:, 1] > 1) + .4 * (z[:, 2] < -1) - .3 * (z[:, 4] > 1),
    "两两交互": lambda z: -.1 * z[:, 1] * z[:, 4] + .08 * z[:, 2] * z[:, 0],
    "低开会弹": lambda z: -.25 * z[:, 5],
    "只有低开 2% 以上才弹": lambda z: .5 * (z[:, 6] <= -.02)}


def real(R=60, H=3, only=None):
    """真实特征、真实信号位置；收益 = 当天合格股票的真实收益去均值后随机打乱 + 注入的已知效应。真实新增优势 = 0。"""
    E = engine.Engine("explore")
    K = NNControl(E)
    rng = np.random.default_rng(20261223)
    masks = signal_masks(E, K)
    for q, (name, (m, gap, cand, fit)) in enumerate(masks.items()):
        if only and q not in only:
            continue
        t, j = np.where(m)
        t1 = time.time()
        new, old = ({s: np.zeros((len(E.days), R)) for s in SHAPES} for _ in range(2))
        on, on_old, used, dist = np.zeros(len(E.days), bool), np.zeros(len(E.days), bool), 0, []
        for d, pos, groups in K.weights(t, j, gap=gap, cand=cand, fit=fit):
            if not groups:
                continue
            ev = j[np.concatenate([pos[g[0]] for g in groups])]
            allc = np.unique(np.concatenate([np.where(E.P.elig[d] & np.isfinite(K.gap(d)))[0], ev] + [g[1] for g in groups]))
            X = np.stack([K.X[f][d] for f in FEATS] + [K.gap(d)], 1)[allc]
            X = np.where(np.isfinite(X), X, np.nanmean(X, 0))
            z = np.c_[np.clip((X - X.mean(0)) / X.std(0), -6, 6), X[:, 5]]
            y = E.legs(np.full(len(allc), d), allc, d + 1 + H)[0] * 100
            y = y - y.mean()
            Y = np.stack([y[rng.permutation(len(y))] for _ in range(R)], 1)
            loc = np.full(E.o.shape[1], -1)
            loc[allc] = np.arange(len(allc))
            lab = E.lab[d, allc]
            same = [(lab == lab[loc[q]]) & (allc != q) & (lab >= 0) for q in ev]
            on[d], on_old[d] = True, all(x.sum() >= 5 for x in same)
            used += len(ev)
            dist.append(np.concatenate([g[4] for g in groups]).mean())
            for s, f in SHAPES.items():
                YY = Y + f(z)[:, None]
                new[s][d] = (YY[loc[ev]] - np.concatenate([g[2] @ YY[loc[g[1]]] for g in groups])).mean(0)
                if on_old[d]:
                    old[s][d] = (YY[loc[ev]] - np.stack([YY[x].mean(0) for x in same])).mean(0)
        print(f"\n{name}：{used} / {len(t)} 笔有对照，{on.sum()} 天（信号共 {len(np.unique(t))} 天），平均距离 {np.mean(dist):.1f}，{time.time() - t1:.0f} 秒", flush=True)
        for lab_, box, o in (("新对照", new, on), ("旧 25 格", old, on_old)):
            lo, row = np.flatnonzero(o)[0], []
            for s, v in box.items():
                mu, tt = hac_t((v[lo:], o[lo:]), H + 20)
                row.append(f"{s} {mu.mean():+.2f}（{(tt >= 2.25).mean():.0%}/{(tt >= 3).mean():.0%}）")
            print(f"  {lab_}：平均假优势（t≥2.25 / t≥3 误报）", "；".join(row), f"；标准误 {np.median(np.abs(mu / tt)):.3f}", flush=True)
    # 正式接口的速度：收益在当天候选里打乱后再交给它，不输出收益
    t, j = np.where(masks["全部非一字首板"][0])
    legs = E.legs
    E.legs = lambda a, b, p: (lambda q: (rng.permutation(q[0]), q[1], q[2], q[3]))(legs(a, b, p))
    t2 = time.time()
    c = K.control(t, j, rng.integers(1, 6, len(t)))
    print(f"\n正式接口：{len(t)} 笔、五种持有天数，{time.time() - t2:.0f} 秒；有对照 {c['ctrl'].notna().mean():.1%}")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    if what in ("synthetic", "all"):
        synthetic()
    if what in ("real", "all"):
        real(R=int(sys.argv[2]) if len(sys.argv) > 2 else 60, only=[int(x) for x in sys.argv[3].split(",")] if len(sys.argv) > 3 else None)
