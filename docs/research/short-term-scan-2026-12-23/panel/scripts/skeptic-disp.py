"""候选 B 的检验力：量全市场隔夜、日内收益的波动。不分涨跌组，只输出标准差，不输出任何均值；另数 B 的信号个数。数据止于锁箱前。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-disp.py
"""
import sys
from pathlib import Path

import numpy as np

R = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(R / "short-term-theme-2026-12-23"), str(R.parents[1] / "research-py")]
import lib  # noqa: E402

P = lib.panel("explore")
s = np.asarray((P.days >= "2010-01-01") & (P.days <= P.last_exit))
c, o = P.close_adj, P.open_adj
ff = c.copy()
for i in range(1, len(ff)):
    ff[i] = np.where(np.isfinite(ff[i]), ff[i], ff[i - 1])
night = np.full(c.shape, np.nan)
night[:-1] = o[1:] / ff[:-1] - 1                 # t 收盘 → t+1 开盘
day = np.full(c.shape, np.nan)
day[:-1] = c[1:] / o[1:] - 1                     # t+1 开盘 → t+1 收盘
pool = P.elig & (np.nan_to_num(P.adv) >= 2e8)
sh = np.char.startswith(np.asarray(P.codes, str), "6")
auction = ~sh[None, :] | np.asarray(P.days >= "2018-08-20")[:, None]      # 当天有收盘集合竞价：深市全程，沪市 2018-08-20 起
prevc = np.vstack([np.full((1, c.shape[1]), np.nan), ff[:-1]])
fall = (c / prevc - 1 <= -0.01) & ~P.close_limit_down if hasattr(P, "close_limit_down") else (c / prevc - 1 <= -0.01) & (c / prevc - 1 > -0.095)
for lab, m in (("深市全程 + 沪市 2018-08-20 起", auction), ("沪市 2018-08-20 前", ~auction)):
    n = (pool & fall & m)[s].sum(1)
    y = np.asarray(P.days[s].year)
    print(f"B 信号（收跌 ≥1%、没跌停）{lab}：{n.sum()} 笔，≥20 只的信号日 {(n >= 20).sum()}（2017 前 {(n[y < 2017] >= 20).sum()} / 后 {(n[y >= 2017] >= 20).sum()}），每天中位 {np.median(n[n > 0]):.0f} 只")
rng = np.random.default_rng(20261223)


def hac_sd(x, B=20):
    u = x - x.mean()
    v = u @ u / len(u) + 2 * sum((1 - q / (B + 1)) * (u[q:] @ u[:-q]) / len(u) for q in range(1, B + 1))
    return np.sqrt(max(v, 1e-18))


for pname, pool_ in (("主口径：有收盘竞价的", pool & auction), ("对比：全部", pool)):
  print("\n" + pname)
  for name, r in (("隔夜（买单）", night), ("次日日内（卖单）", day)):
      rows, cs, half = [], [], []
      for i in np.where(s)[0]:
          x = r[i, pool_[i] & np.isfinite(r[i])]
          if len(x) < 40:
              rows.append(np.nan); half.append(np.nan); continue
          x = x[rng.permutation(len(x))]
          h = len(x) // 2
          rows.append(x.mean()); half.append(x[:h].mean() - x[h:].mean()); cs.append(x.std())
      y, m, h = np.asarray(P.days[s].year), np.array(rows), np.array(half)
      print(f"{name}：有效 {np.isfinite(m).sum()} 天")
      for lab, k in (("全段", y > 0), ("2010–2016", y < 2017), ("2017–2023", y >= 2017), ("2018-08-20 起", np.asarray(P.days[s] >= "2018-08-20"))):
          a, b = m[k & np.isfinite(m)], h[k & np.isfinite(h)]
          sa, sb, n = hac_sd(a), hac_sd(b), len(a)
          f = lambda sd, crit: (crit + 0.8416) * sd / np.sqrt(n) * 100
          print(f"  {lab}: 全池日均值的波动 {a.std()*100:.2f}（计自相关 {sa*100:.2f}）；随机对半之差 {sb*100:.2f}；"
                f"最小可测 t≥3：绝对 {f(sa,3):.3f}、相对 {f(sb,3):.3f} 点")
      print(f"  单只之间的离散度中位 {np.median(cs)*100:.2f}")
      a = m[np.isfinite(m)]
      for lab, sd in (("绝对", hac_sd(a)), ("相对", hac_sd(h[np.isfinite(h)]))):
          print(f"  前推测 0.14 点（单侧 5%、八成把握），{lab}口径：{(2.486 * sd / 0.0014) ** 2 / 242:.1f} 年")
