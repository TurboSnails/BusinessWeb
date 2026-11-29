import json
import sys

d = json.load(open(sys.argv[1]))
pt = lambda v, n=2: '无' if v is None else (f'{abs(v):.{n}f}' if float(f'{abs(v):.{n}f}') == 0 else ('+' if v > 0 else '−') + f'{abs(v):.{n}f}')
pc = lambda v: '无' if v is None else (('−' if v < 0 else '') + f'{abs(v):.2f}%')
sh = lambda v: '无' if v is None else f'{v:.2f}'


def table(rows, full=False):
    if full:
        print('| 研究 · 写法 | 窗口 | 对照 | 年化 候选 / 对照 | 最大回撤 候选 / 对照 | 夏普 候选 / 对照 | 年化差 | 回撤差 | 夏普差 | 本口径 | 原判定 | 原门槛 |')
        print('|---|---|---|---|---|---|---:|---:|---:|---|---|---|')
    else:
        print('| 研究 · 写法 | 窗口 · 对照 | 年化差 | 回撤差 | 夏普差 | 本口径 | 原判定 | 主要保留 |')
        print('|---|---|---:|---:|---:|---|---|---|')
    for r in rows:
        nm = f"{r['study']} {r['name']}" + ('' if r['kind'] == '确认候选' else f"（{r['kind']}）")
        cls = r['cls'] + ('（借钱，不适用）' if r['lev'] else '')
        note = f"（{r['clsNote']}）" if r['clsNote'] and not r['lev'] else (f"（{r['clsNote'].split('；', 1)[1]}）" if r['lev'] and '；' in r['clsNote'] else '')
        if full:
            print(f"| {nm} | {r['window']} | {r['ctrlName']} | {pc(r['cand']['ann'])} / {pc(r['ctrl']['ann'])} | {pc(r['cand']['mdd'])} / {pc(r['ctrl']['mdd'])} | {sh(r['cand']['sharpe'])} / {sh(r['ctrl']['sharpe'])} | {pt(r['dAnn'])} | {pt(r['dMdd'])} | {pt(r['dSharpe'], 3)} | {cls}{note} | {r['orig']} | {r['origGate']} |")
        else:
            print(f"| {nm} | {r['window']} · {r['ctrlName']} | {pt(r['dAnn'])} | {pt(r['dMdd'])} | {pt(r['dSharpe'], 3)} | {cls}{note} | {r['orig']} | {'、'.join(r['flags'])}：{r['caveat']} |")


Q = ['进攻型够格', '防守型够格', '攻守都够格']
leads = [r for r in d['rows'] if r['cls'] in Q and not r['lev']]
groups = [
    ('美股综合策略（对照现行 v2.2，不借钱）', lambda r: r['scope'] == 'us'),
    ('美股 / 多资产 / 加密的单一组合（对照一直持有或该研究的持有基准）', lambda r: r['scope'] == 'single' and r['market'] not in ('A 股', '港股')),
    ('A 股 / 港股（对照一直持有该指数）', lambda r: r['market'] in ('A 股', '港股')),
]
which = sys.argv[2]
if which == 'leads':
    for title, f in groups:
        sel = [r for r in leads if f(r)]
        print(f'\n### {title}（{len(sel)} 行）\n')
        table(sel)
else:
    for title, f in groups:
        sel = [r for r in d['rows'] if f(r)]
        print(f'\n### {title}（{len(sel)} 行）\n')
        table(sel, full=True)
