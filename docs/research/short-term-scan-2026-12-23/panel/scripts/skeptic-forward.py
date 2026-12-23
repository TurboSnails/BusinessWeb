"""前推观察要多久：固定样本所需年数，以及每年看一次、可提前停的序贯门槛。全部合成。用法同 skeptic-power.py。"""
import numpy as np
from scipy.stats import norm


def years(sd, edge, days_per_year, alpha=0.05, power=0.8):
    return ((norm.ppf(1 - alpha) + norm.ppf(power)) * sd / edge) ** 2 / days_per_year


def obf(looks, alpha, rng, sims=400000):
    """O'Brien-Fleming 形：第 k 次看的门槛 = c·√(K/k)。用合成随机游走定 c。"""
    z = np.cumsum(rng.standard_normal((sims, looks)), 1) / np.sqrt(np.arange(1, looks + 1))
    shape = np.sqrt(looks / np.arange(1, looks + 1))
    return float(np.quantile((z / shape).max(1), 1 - alpha)) * shape


def main():
    rng = np.random.default_rng(20261223)
    print("一、前推要几年（单侧 5%，八成把握；波动取 L-159 / L-143 反推值，百分点）")
    rows = [("S1 等情绪修复再买（原样 +1.92）", 7.41, 1.92, 4.1), ("  同上，优势打对折", 7.41, 0.96, 4.1),
            ("3 日题材类，每年 45 天", 5.22, 1.0, 45), ("5 日篮子，每年 120 天", 6.0, 1.0, 120), ("5 日篮子，每年 120 天", 6.0, 0.5, 120),
            ("候选 A 回避：全部首板，1 日（L-159 毛差 0.44）", 2.86, 0.44, 240), ("  同上，优势打对折", 2.86, 0.22, 240),
            ("候选 A 回避：上榜无机构，5 日（L-143 约 0.72）", 7.36, 0.72, 170),
            ("候选 B 买在开盘，波动 0.8 是假设", 0.8, 0.14, 242), ("候选 C 转债每周一次，波动 1.4", 1.4, 0.3, 48), ("  同上，优势 0.5", 1.4, 0.5, 48),
            ("候选 D 压力日，5 日", 5.0, 1.0, 23), ("  同上，优势 1.5", 5.0, 1.5, 23)]
    for n, sd, e, d in rows:
        print(f"  {n:26s} 波动 {sd:.2f} 优势 {e:.2f} 每年 {d:5.1f} 天 → {years(sd, e, d):6.1f} 年")

    print("\n   历史段能测出多小的净优势（t≥2.25、八成把握）")
    for n, sd, d in (("候选 B，3300 天", 0.8, 3300), ("候选 C，约 290 周", 1.4, 290), ("候选 D，320 个压力日", 5.0, 320), ("候选 D，只数 150 次互不相连的", 5.0, 150)):
        print(f"     {n}: {(2.25 + norm.ppf(0.8)) * sd / np.sqrt(d):.2f} 点；门槛提到 t≥3：{(3 + norm.ppf(0.8)) * sd / np.sqrt(d):.2f} 点")

    K = 3
    b = obf(K, 0.05, rng)
    print(f"\n二、每年看一次、最多 {K} 年：t 门槛依次 " + " / ".join(f"{x:.2f}" for x in b))
    for drift in (0.0, 1.5, 2.5, 3.5):     # 满 3 年时 t 的期望值
        z = (np.cumsum(rng.standard_normal((200000, K)) + drift / np.sqrt(K), 1)) / np.sqrt(np.arange(1, K + 1))
        win = (z >= b).any(1)
        lose = z[:, 1] < 0                                   # 第 2 年末累计为负就停
        first_win2 = (z[:, :2] >= b[:2]).any(1)
        print(f"  满 3 年 t 期望 {drift}: 通过 {np.mean(win & ~(lose & ~first_win2)):.1%}，第 2 年末因累计为负停掉 {np.mean(lose & ~first_win2):.1%}")
    print("\n三、如果不设规矩、每月看一次、见到 t≥1.645 就算过：3 年内全假规则的误过率 ", end="")
    z = np.cumsum(rng.standard_normal((100000, 36)), 1) / np.sqrt(np.arange(1, 37))
    print(f"{(z[:, 2:] >= 1.645).any(1).mean():.0%}")


if __name__ == "__main__":
    main()
