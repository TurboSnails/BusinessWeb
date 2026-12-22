"""冻结后追加（不替换主条目）：网站、影子运行与旧 L-152 实际使用的牛熊比值 510300÷510880（上证红利 ETF，自己复权）。
主条目用任务写明的 000300÷000922。规则其余部分逐字复用 broad.py，只换比值这一个输入。输出 part_site.json。"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B
from lib import *
r = (B.E('510300').P / B.E('510880').P).dropna(); m = r.rolling(20).mean(); B.BULL = (r > m)[m.notna()]
T = '（冻结后追加：比值用 510300÷510880）'; out = []
out.append(B.L004('L-004/etf4-510880', '规则④ 四只宽基 ETF' + T, B.FOUR, '2018-01-02'))
out.append(B.L004('L-004/etf4-2020-510880', '规则④ 四只宽基 ETF，2020 年起步' + T, B.FOUR, '2020-01-02'))
out.append(B.L152('L-152/base-510880', '512890 与规则④各半，原方案' + T, '2020-01-02', False, 0.0))
out.append(B.L152('L-152/yearly-510880', '512890 与规则④各半，每年恢复 + 空仓 1.5%' + T, '2020-01-02', True, CASH))
for e in out: e['added_after_freeze'] = True
json.dump(out, open('/private/tmp/bwrb/cn/part_site.json', 'w'), ensure_ascii=False, default=lambda o: o.item())
# 与旧数字的剩余差：旧脚本从首日收盘起算、不计首日建仓费；这里去掉首日再算一遍
d, p = window(B.CAL, '2020-01-02', '2026-11-27')
def tail(f): n = nav_of(f[1:]); y = (d[-1] - d[0]).days / 365.25; return n[-1] ** (1 / y) - 1, mdd(n)
def rule4(rate):
    fs, ps = B.subs(B.FOUR, d, p, rate=rate); f, sh = B.blend(fs); return f, sum(a * b for a, b in zip(sh, ps))
fl = sub_open(np.ones(len(d)), *B.legs('512890', d), np.zeros(len(d)), .001)
hold = B.blend(B.subs(B.FOUR, d, p, mode='hold')[0])[0]
rows = {}
f0, h0 = rule4(0.0); f1, h1 = rule4(CASH)
for n, f, old in (('规则④ 2020 空仓0%', f0, (8.83, -19.26)), ('L-152 原方案', B.combo(fl, f0, h0, d, .5, False, .001)[0][0], (9.84, -12.39)),
                  ('L-152 每年恢复+1.5%', B.combo(fl, f1, h1, d, .5, True, .001)[0][0], (10.71, -12.22)), ('单持512890', fl, (10.81, -16.53)), ('四宽基持有', hold, (3.68, -44.15))):
    a = nav_of(f); y = (d[-1] - p).days / 365.25; rows[n] = {'本次口径': [100 * (a[-1] ** (1 / y) - 1), 100 * mdd(a)], '从首日收盘起算': [100 * z for z in tail(f)], '旧': old}
    print(n, {k: [round(float(q), 2) for q in v] for k, v in rows[n].items()})
json.dump(rows, open(f'{HERE}/start-convention-check.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
