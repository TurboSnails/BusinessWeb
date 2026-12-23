"""事前概率：已测过多少条、没有一条过，下一条是真的概率还剩多少；以及「挑过再提」会把假规则的过关率抬多高。
全部是公式和合成数据。用法同 skeptic-power.py。
"""
import numpy as np
from scipy.stats import norm


def posterior(prior_mean, prior_n, fails, power):
    """基准率 π ~ Beta(prior_mean·prior_n, 其余)；每次检验若为真有 power 的机会过关。看到 fails 次独立不过之后 π 的均值。"""
    p = np.linspace(1e-6, 1 - 1e-6, 200001)
    a, b = prior_mean * prior_n, (1 - prior_mean) * prior_n
    w = p ** (a - 1) * (1 - p) ** (b - 1) * (1 - p * power) ** fails
    return float((p * w).sum() / w.sum())


def truth_given_pass(pi, power, alpha):
    return pi * power / (pi * power + (1 - pi) * alpha)


def false_pass_after_pick(m, rho, rng, sims=200000, crit=2.25, reuse=0.9):
    """假规则：别人（或自己）在同一段历史上试过 m 个相关写法，挑最好的来提。
    同一段历史复测的 t 与当初看到的 t 相关 reuse。返回复测过门槛的概率。"""
    z = np.sqrt(rho) * rng.standard_normal((sims, 1)) + np.sqrt(1 - rho) * rng.standard_normal((sims, m))
    seen = z.max(1)
    again = reuse * seen + np.sqrt(1 - reuse ** 2) * rng.standard_normal(sims)
    return float((again >= crit).mean())


def main():
    rng = np.random.default_rng(20261223)
    print("一、基准率（扣费后真有用、且大到值得做的规则占多少）")
    print("事前 5% / 10% / 20%，独立不过次数 n，真规则能过关的把握 50%：")
    for n in (0, 5, 8, 12, 17):
        print(f"  n={n:2d}: " + " / ".join(f"{posterior(m, 10, n, 0.5):.1%}" for m in (0.05, 0.10, 0.20)))
    print("真规则能过关的把握只有 25%：")
    for n in (5, 8, 12, 17):
        print(f"  n={n:2d}: " + " / ".join(f"{posterior(m, 10, n, 0.25):.1%}" for m in (0.05, 0.10, 0.20)))

    print("\n二、假规则的过关率（门槛 t≥2.25，单侧名义 1.2%）：提案前在同一段历史上挑过 m 个写法（两两相关 0.5）")
    fp = {}
    for m in (1, 3, 10, 30):
        fp[m] = false_pass_after_pick(m, 0.5, rng)
        print(f"  m={m:2d}: {fp[m]:.1%}   若门槛提到 t≥3：{false_pass_after_pick(m, 0.5, rng, crit=3.0):.1%}")

    print("\n三、过关之后是真的概率（基准率 × 把握 × 假过关率）")
    for pi in (0.03, 0.05, 0.10):
        for pw in (0.3, 0.6):
            print(f"  基准 {pi:.0%} 把握 {pw:.0%}: " + "  ".join(f"m={m}:{truth_given_pass(pi, pw, a):.0%}" for m, a in fp.items()))

    print("\n四、一批里至少找到一条真的（既真又过关）的概率")
    for k in (3, 5, 10):
        print(f"  {k} 条: " + "  ".join(f"基准{pi:.0%}/把握{pw:.0%}: {1-(1-pi*pw)**k:.1%}" for pi in (0.03, 0.05, 0.10) for pw in (0.3, 0.6)))

    print("\n五、一堆全假的报告格里，最好一格的 t 平均有多高")
    for n in (10, 25, 55):
        for rho in (0.0, 0.5):
            z = np.sqrt(rho) * rng.standard_normal((40000, 1)) + np.sqrt(1 - rho) * rng.standard_normal((40000, n))
            x = z.max(1)
            print(f"  {n} 格、相关 {rho}: 平均 {x.mean():.2f}，超过 1.94 的概率 {(x > 1.94).mean():.0%}")


if __name__ == "__main__":
    main()
