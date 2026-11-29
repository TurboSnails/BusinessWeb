#!/usr/bin/env python3
"""L-060 第 1 阶段功效估计：只用基准序列的无条件统计量与信号时点，不算任何候选收益。

用到：
- 标普月收益（站内现行口径：月均价涨跌 + 股息率 ÷ 12）与 3 个月国库券，来自
  docs/research/return-objective-2026-11-28/inputs.json（已冻结，RETURN-OBJECTIVE 用过）；只取全样本均值、标准差。
- 白银月均价（世界银行）：只取「白银 − 标普」月收益差的全样本标准差（无条件，不按信号切分）。
- v2.2 月度档位（同一文件）：只用来算窗口内 M13 的原有暴露，进而得到加仓幅度 Δexp。
- 信号月：count.json 的 J（P_G ≥ 0.90 且 P_RV ≥ 0.90）。

近似：窗口内月收益独立同分布、波动按「信号月 RV ÷ 全样本平均 RV」放大（上界）或不放大（下界）；
事件级检验（每个合并后的窗口算一个观测），单边 α = 0.10、检验力 0.80。
"""
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ro = json.loads((ROOT / 'docs/research/return-objective-2026-11-28/inputs.json').read_text())
cnt = json.loads((HERE / 'counts.json').read_text())
inp = json.loads((HERE / 'inputs.json').read_text())

rets = {m: (r, c) for m, r, c in ro['monthly']['returns'] if '1973-03' <= m <= '2026-10'}
share = ro['equityShare']
tier = dict(ro['monthly']['timeline'])
months = sorted(rets)
ex = [rets[m][0] - rets[m][1] for m in months]
mu = sum(ex) / len(ex)
sd = math.sqrt(sum((x - mu) ** 2 for x in ex) / (len(ex) - 1))


def madd(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f'{y + mo // 12:04d}-{mo % 12 + 1:02d}'


Z = 1.2816 + 0.8416
L = 6  # 持有 6 个月：信号月 t → t+2 … t+7（与 v2.2 的 d+2 执行一致）
out = {}
for name in ('J', 'JI'):
    sig = [m for m, v in cnt['monthly'].items()
           if v['pG'] is not None and v['pG'] >= 0.9 and (
               (name == 'J' and (v['pRV'] or 0) >= 0.9) or (name == 'JI' and (v['pIV'] or 0) >= 0.9))]
    win = sorted({madd(s, k) for s in sig for k in range(2, 2 + L)} & set(months))
    # 合并成独立窗口
    groups = []
    for m in win:
        if groups and madd(groups[-1][-1], 1) == m:
            groups[-1].append(m)
        else:
            groups.append([m])
    base_exp = [min(1.3, 1.3 * share[tier[madd(m, -2)]]) for m in win if madd(m, -2) in tier]
    dexp = sum(1.3 - e for e in base_exp) / len(base_exp)
    rv = {m: v['rv'] for m, v in cnt['monthly'].items() if v['rv'] is not None and '1973-03' <= m <= '2026-10'}
    k_hi = (sum(rv[m] for m in sig) / len(sig)) / (sum(rv.values()) / len(rv))
    n = len(groups)
    Lbar = len(win) / n
    years = len(months) / 12
    res = {'signalMonths': len(sig), 'windows': n, 'overlayMonths': len(win), 'avgWindowMonths': Lbar,
           'avgBaseExposureM13': sum(base_exp) / len(base_exp), 'deltaExposure': dexp, 'stressScale': k_hi}
    for lab, k in (('noScale', 1.0), ('rvScale', k_hi)):
        sdw = sd * k * math.sqrt(Lbar)
        mde_w = Z * sdw / math.sqrt(n)  # 每个窗口相对无条件均值需要多出的超额
        res[lab] = {
            'windowSd': sdw,
            'mdeWindowExcess': mde_w,
            'mdePerMonth': mde_w / Lbar,
            'mdeAsMultipleOfUncondMonthlyExcess': (mde_w / Lbar) / mu,
            'impliedDeltaCagrPp': 100 * dexp * mde_w * n / years,
            # 无择时信息时，单靠提高暴露 ΔCAGR > 0 的概率（说明「ΔCAGR > 0」这一条单独没有区分力）
            'pDeltaPositiveUnderH0': 0.5 * (1 + math.erf((dexp * mu * len(win)) / (dexp * sdw * math.sqrt(n)) / math.sqrt(2))),
        }
    out[name] = res

# C2：窗口内 0.30 的白银替代 0.30 的标普，事件级「白银 − 标普」差的检出门槛（无条件差的标准差）
wb = {m: s for m, g, s in inp['monthly']['wb']}
diff = []
for m in months:
    p = madd(m, -1)
    if m in wb and p in wb:
        diff.append((wb[m] / wb[p] - 1) - rets[m][0])
dsd = math.sqrt(sum((x - sum(diff) / len(diff)) ** 2 for x in diff) / (len(diff) - 1))
J = out['J']
mde_c2 = Z * dsd * math.sqrt(J['avgWindowMonths']) / math.sqrt(J['windows'])
out['C2'] = {'silverMinusSpxMonthlySd': dsd, 'mdeWindowSilverMinusSpx': mde_c2,
             'impliedDeltaCagrPp': 100 * 0.30 * mde_c2 * J['windows'] / (len(months) / 12),
             'note': '只用无条件标准差；1973–2026 白银月波动约为标普的 2 倍以上'}
out['benchmark'] = {'months': len(months), 'meanMonthlyExcess': mu, 'sdMonthlyExcess': sd}
(HERE / 'power.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps(out, ensure_ascii=False, indent=1))
