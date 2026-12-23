"""检验力：从已公布的结果 json 反推每个信号日的波动，算「要多少笔、多大净优势才有八成把握」。
只读 L-159、L-143、L-144 已公布的汇总数字；模拟部分全是合成数据。不碰行情。
用法：research-py/.venv/bin/python docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-power.py
"""
import json
from pathlib import Path

import numpy as np
from scipy.stats import norm

R = Path(__file__).resolve().parents[3]
Z80 = norm.ppf(0.8)


def published():
    """(名称, 持有天数, 笔数, 信号日数, 均值, t, 每个信号日的等效标准差)。等效标准差 = |均值/t|×√信号日数，已含重叠窗口的放大。"""
    out = []
    a = json.loads((R / "short-term-theme-2026-12-23/results-short-explore-main.json").read_text())
    for k, H in (("S1", 3), ("S2", 3), ("S3", 4), ("S4", 1), ("S5", 10)):
        out.append((f"L-159 {k}", H, a[k]["n"], a[k]["n_days"], a[k]["mean"], a[k]["t_hac"]))
    b = json.loads((R / "short-term-theme-2026-12-23/results-short-explore-report.json").read_text())
    for k, H in (("S4 旧题材首板", 1), ("S4 无题材首板", 1), ("S4 持有 2 日", 2), ("S4 持有 3 日", 3), ("S4 持有 5 日", 5),
                 ("S4 持有 10 日", 10), ("S1 持有 5 日", 5), ("S1 持有 10 日", 10), ("S1 等情绪修复再买", 3), ("S2 冰点无题材", 3)):
        v = b[k]
        out.append((f"L-159 {k}", H, v["n"], v["n_days"], v["mean"], v["t_hac"]))
    for f in ("zhuli-orderflow-2026-12-08/results-explore-main.json", "zhuli-footprint-2026-12-08/results-explore-main-H1.json"):
        for v in json.loads((R / f).read_text()):
            s = v["stats"]
            if v["H"] <= 20:
                out.append((v["name"], v["H"], s["n_ok"], s["n_days"], s["day_mean"], s["t_nw"]))
    return [r + (abs(r[4] / r[5]) * np.sqrt(r[3]),) for r in out]


def mde(sd, n_days, crit=2.25):
    """最小可测净优势：(门槛 t + 0.84) × 标准差 ÷ √信号日数。"""
    return (crit + Z80) * sd / np.sqrt(n_days)


def need_days(sd, edge, crit=2.25):
    return ((crit + Z80) * sd / edge) ** 2


def hac_t(x, w, B):
    """与 L-159 engine.boot 同式：全日历影响值、Bartlett 带宽 B。x、w 形状 (模拟次数, 日历天数)。"""
    n = x.shape[1]
    mu = x.sum(1) / w.sum(1)
    u = (x - mu[:, None] * w) / w.mean(1)[:, None]
    s = (u * u).mean(1)
    for q in range(1, B + 1):
        s = s + 2 * (1 - q / (B + 1)) * (u[:, q:] * u[:, :-q]).sum(1) / n
    return mu, mu / np.sqrt(np.maximum(s, 1e-18) / n)


def simulate(edge, H, days_per_year, k, sd_c, sd_i, rng, years=13.7, sims=1500):
    """合成交易：信号日随机，日内 k 笔；共同部分是 H 日重叠的市场外噪声，个股部分厚尾（t4）。返回每次模拟的 t 和前后段均值。"""
    n = int(years * 242)
    e = rng.standard_normal((sims, n + H))
    cs = np.cumsum(np.concatenate([np.zeros((sims, 1)), e], 1), 1)
    common = (cs[:, H:H + n] - cs[:, :n]) / np.sqrt(H) * sd_c
    on = rng.random((sims, n)) < days_per_year / 242
    idio = rng.standard_t(4, (sims, n)) / np.sqrt(2) * sd_i / np.sqrt(k)
    x = np.where(on, edge + common + idio, 0.0)
    w = on.astype(float)
    mu, t = hac_t(x, w, H + 20)
    h = n // 2
    return mu, t, x[:, :h].sum(1) / np.maximum(w[:, :h].sum(1), 1), x[:, h:].sum(1) / np.maximum(w[:, h:].sum(1), 1)


def main():
    P = published()
    print("一、已公布结果反推的波动（百分点）")
    print(f"{'名称':28s} 持有 笔数  信号日  日波动  标准误  八成把握要的净优势(t≥2.25)")
    for n, H, k, d, m, t, sd in P:
        print(f"{n:28s} {H:3d} {k:6d} {d:5d} {sd*100:6.2f} {sd/np.sqrt(d)*100:6.2f} {mde(sd, d)*100:6.2f}")

    # 日内笔数对波动的影响：方差 = 共同 + 个股/每日笔数，用持有 1 日的三组首板拟合
    g = [r for r in P if r[1] == 1]
    A = np.array([[1, r[3] / r[2]] for r in g])
    c, i = np.linalg.lstsq(A, np.array([r[6] ** 2 for r in g]), rcond=None)[0]
    print(f"\n二、方差分解（持有 1 日，三组首板）：共同 {np.sqrt(max(c,0))*100:.2f}%  单笔个股 {np.sqrt(i)*100:.2f}%")

    print("\n三、门槛 t≥2.25 时，八成把握需要的信号日数（按 L-159 实际日波动）")
    use = {"1 日": 4.36, "3 日": 5.22, "5 日": 6.24, "10 日": 8.42}
    print("持有   日波动  " + "".join(f"{e:>8.2f}点" for e in (0.3, 0.5, 0.8, 1.0, 1.5, 2.0)))
    for h, sd in use.items():
        print(f"{h:5s} {sd:6.2f} " + "".join(f"{need_days(sd, e):9.0f}" for e in (0.3, 0.5, 0.8, 1.0, 1.5, 2.0)))
    print("分散篮子（每日 ≥12 笔）按 L-159 无题材首板的日波动 2.85（1 日）和冰点无题材 5.0（3 日）：")
    for lab, sd in (("1 日篮子", 2.85), ("3 日篮子", 5.0)):
        print(f"{lab} {sd:6.2f} " + "".join(f"{need_days(sd, e):9.0f}" for e in (0.3, 0.5, 0.8, 1.0, 1.5, 2.0)))

    print("\n四、合成数据核对，以及叠加全部关卡后的实际通过率（持有 5 日，共同 3.5%、单笔 11%，每日 5 笔，约等于日波动 6%）")
    rng = np.random.default_rng(20261223)
    crit5 = max(2.25, norm.ppf(1 - 0.05 / 5))
    print("每年信号日 真净优势  只看t≥2.25  t过Holm(5条)  再要两段都>0  再要30%代码验证t≥2")
    for dpy in (10, 40, 120):
        for edge in (0.0, 0.005, 0.01, 0.02):
            mu, t, a, b = simulate(edge, 5, dpy, 5, 0.035, 0.11, rng)
            _, tv, _, _ = simulate(edge, 5, dpy * 0.7, 2, 0.035, 0.11, rng)   # 验证区：笔数少，日内约 2 笔；这里当作独立，偏乐观
            g1, g2 = t >= 2.25, t >= crit5
            g3 = g2 & (a > 0) & (b > 0)
            print(f"{dpy:8d} {edge*100:8.1f}点 {g1.mean():10.1%} {g2.mean():10.1%} {g3.mean():11.1%} {(g3 & (tv >= 2)).mean():14.1%}")


if __name__ == "__main__":
    main()
