"""manager 独立核验：只读 worker 交付的逐期净值，自己重算年化 / 回撤 / 判定，并做结构检查。
用法：python -I check_series.py <worker 目录> [额外 series 目录]
不 import 任何 worker 代码；只用标准库。"""
import csv, json, sys, math
from datetime import date
from pathlib import Path
CUT = '2026-11-30'
def load(p):
    rows = list(csv.DictReader(p.open()))
    return [(r['date'], float(r['strategy']), float(r['benchmark']), float(r['weight']) if r.get('weight') not in (None, '', 'nan') else None) for r in rows]
def cagr(d, v): return (v[-1]/v[0])**(365.25/(date.fromisoformat(d[-1][:10])-date.fromisoformat(d[0][:10])).days)-1
def mdd(v):
    pk, m = -math.inf, 0.0
    for x in v: pk = max(pk, x); m = min(m, x/pk-1)
    return m
def main():
    w = Path(sys.argv[1]); dirs = [w/'series']+[Path(x) for x in sys.argv[2:]]
    res = json.loads((w/'results.json').read_text()); bad = 0
    for r in res:
        f = next((d/(r['id'].replace('/', s)+'.csv') for d in dirs for s in ('_', '-', '__') if (d/(r['id'].replace('/', s)+'.csv')).exists()), None)
        msg = []
        if f is None: print(f"{r['id']:28} 没有净值文件"); continue
        s = load(f); d = [x[0] for x in s]
        if d != sorted(set(d)): msg.append('日期乱序或重复')
        if d[-1][:10] > CUT: msg.append(f'越过截止日 {d[-1]}')
        if any(not math.isfinite(x[1]) or x[1] <= 0 or x[2] <= 0 for x in s): msg.append('净值非正或缺失')
        ws = [x[3] for x in s if x[3] is not None]
        if ws and (max(ws) > 1.0001 or min(ws) < -1e-6): msg.append(f'仓位越界 {min(ws):.3f}~{max(ws):.3f}')
        sv, bv = [x[1] for x in s], [x[2] for x in s]
        c, cb, m, mb = cagr(d, sv), cagr(d, bv), mdd(sv), mdd(bv)
        for k, a, b in (('年化', c, r['strategy']['cagr']), ('回撤', m, r['strategy']['mdd']), ('基准年化', cb, r['benchmark']['cagr']), ('基准回撤', mb, r['benchmark']['mdd'])):
            if b is None or abs(a-b) > 5e-4: msg.append(f'{k} 重算 {a:.4f} ≠ 报告 {b}')
        dc, dm = c-cb, abs(m)-abs(mb); p = dc > dm and dc >= -0.01
        if p != r['pass']: msg.append(f'判定不一致 {p}≠{r["pass"]}')
        # 单日异常跳变：策略当日涨跌远大于基准，常见于复权错误
        j = [(d[i], sv[i]/sv[i-1]-1, bv[i]/bv[i-1]-1) for i in range(1, len(s)) if abs((sv[i]/sv[i-1])-(bv[i]/bv[i-1])) > 0.08] if r['freq'] == 'D' else []
        if j: msg.append(f'异常跳变 {len(j)} 次，例 {j[0][0]} {j[0][1]:+.3f}/{j[0][2]:+.3f}')
        bad += bool(msg); print(f"{r['id']:28} {c:7.2%} {m:7.2%} | {cb:7.2%} {mb:7.2%} | {'过' if p else '不过'} {'；'.join(msg)}")
    print('有问题的条目', bad, '/', len(res))
main()
