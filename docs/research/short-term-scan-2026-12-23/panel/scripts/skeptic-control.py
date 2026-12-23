"""对照怎么选才挡得住「其实只是小盘 / 反转」。合成一个只有小盘、反转、低换手三种已知效应、没有任何新东西的市场，
再造一批「看起来像新策略」的假信号，看各种对照下有多少会被误判为有效。全部合成。用法同 skeptic-power.py。
"""
import numpy as np


def world(rng, days=700, n=1200):
    """每个信号日独立的截面。特征都化成标准分；未来 5 日收益（百分点）只由已知特征决定。"""
    size, r20 = rng.standard_normal((2, days, n))
    r5 = 0.5 * r20 + np.sqrt(0.75) * rng.standard_normal((days, n))
    r1 = 0.45 * r5 + np.sqrt(1 - 0.45 ** 2) * rng.standard_normal((days, n))
    tov = 0.3 * r20 - 0.3 * size + np.sqrt(1 - 0.18) * rng.standard_normal((days, n))
    ind = rng.integers(0, 30, n)
    indret = rng.normal(0, 1.5, (days, 30))[:, ind]
    fut = -0.15 * size - 0.10 * r20 - 0.20 * r5 - 0.25 * r1 - 0.20 * tov + indret + rng.standard_t(4, (days, n)) / np.sqrt(2) * 6
    return dict(size=size, r20=r20, r5=r5, r1=r1, tov=tov, ind=ind, fut=fut)


def q5(x):
    return (x.argsort().argsort() * 5 // len(x))


def run(rng, load, k=5):
    """假信号：打分 = 各特征的线性组合 + 噪声，取最高 k 只。load: {特征: 权重}。返回各种对照下的 t。"""
    w = world(rng)
    D, n = w["fut"].shape
    out = {c: [] for c in ("全市场", "市值×20日涨幅 5×5", "五特征最近 20 只", "五特征最近 20 只·同行业优先", "最近 20 只 + 回归修正")}
    F = np.stack([w[f] for f in ("size", "r20", "r5", "r1", "tov")], -1)
    for d in range(D):
        s = sum(v * w[f][d] for f, v in load.items()) + 0.6 * rng.standard_normal(n)
        ev = np.argpartition(-s, k)[:k]
        y, mask = w["fut"][d], np.ones(n, bool)
        mask[ev] = False
        out["全市场"].append(y[ev].mean() - y[mask].mean())
        cell = q5(w["size"][d]) * 5 + q5(w["r20"][d])
        out["市值×20日涨幅 5×5"].append(np.mean([y[e] - y[(cell == cell[e]) & mask].mean() for e in ev]))
        dist = ((F[d][ev][:, None, :] - F[d][None, :, :]) ** 2).sum(-1)
        dist[:, ev] = 1e9
        near = np.argpartition(dist, 20, 1)[:, :20]
        out["五特征最近 20 只"].append(np.mean([y[e] - y[near[a]].mean() for a, e in enumerate(ev)]))
        X = np.c_[np.ones(n), F[d]]
        beta = np.linalg.lstsq(X[mask], y[mask], rcond=None)[0]
        res = y - X @ beta                                   # 先扣掉当天截面上五个特征的线性影响，再和最近的 20 只比
        out["最近 20 只 + 回归修正"].append(np.mean([res[e] - res[near[a]].mean() for a, e in enumerate(ev)]))
        di = dist + 2.0 * (w["ind"][None, :] != w["ind"][ev][:, None])
        ni = np.argpartition(di, 20, 1)[:, :20]
        out["五特征最近 20 只·同行业优先"].append(np.mean([y[e] - y[ni[a]].mean() for a, e in enumerate(ev)]))
    return {c: (np.mean(v), np.mean(v) / (np.std(v, ddof=1) / np.sqrt(D))) for c, v in out.items()}


def main():
    rng = np.random.default_rng(20261223)
    kinds = {"伪装成「超跌」：前 1、5 日大跌": {"r1": -1.0, "r5": -1.0},
             "伪装成「冷门潜伏」：小盘低换手": {"size": -1.0, "tov": -1.0},
             "伪装成「强势回调」：20 日涨、1 日跌": {"r20": 0.8, "r1": -1.0}}
    for name, load in kinds.items():
        res = [run(rng, load) for _ in range(12)]
        print(name, "（真实的新增优势 = 0）")
        for c in res[0]:
            m = np.mean([r[c][0] for r in res])
            t = np.array([r[c][1] for r in res])
            print(f"   {c:20s} 平均「优势」{m:+.2f} 点，平均 t {t.mean():+.2f}，t≥2.25 的比例 {np.mean(t >= 2.25):.0%}")


if __name__ == "__main__":
    main()
