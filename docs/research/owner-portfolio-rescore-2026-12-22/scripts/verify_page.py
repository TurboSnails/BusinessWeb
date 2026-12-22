"""页面危机回放的独立复算（Python，不用页面代码）。在仓库根目录运行：
python3 docs/research/owner-portfolio-rescore-2026-12-22/scripts/verify_page.py
重新实现：周收益 → 协方差/方差 → 保守值与上下限 → 指数逐期 × beta 复利 → 按成本权重买入不动 → 最大回撤。"""
import bisect, datetime as dt, json, pathlib, re
HERE = pathlib.Path(__file__).resolve().parents[1]
ROOT = HERE.parents[2]
cfg = json.load(open(HERE / 'scripts/config-current.json'))
page = json.load(open(HERE / 'outputs/page.json'))
ts = (ROOT / 'src/data/stressScenarios.ts').read_text(encoding='utf-8')
SC = {s['id']: s for s in json.loads(re.search(r'STRESS_SCENARIOS: StressScenario\[\] = (\[.*\])', ts, re.S).group(1))}
def load(t):
    x = json.load(open(ROOT / f'public/data/portfolio-prices/{t}.json'))
    return {d: v for d, v in zip(x['dates'], x['adjClose']) if d <= page['pricesAsOf']}
spy = load('SPY')
alloc = json.load(open(ROOT / 'src/features/investment-plan/ownerAllocation.json'))
entry = {m['code']: m['price'] for g in alloc['groups'] for m in g['members']}
usd = {t: n * entry[t] for t, n in cfg['holdings'].items()}
total = sum(usd.values()) + cfg['cash']

def beta(px):
    monday = lambda d: (lambda x: x - dt.timedelta(days=x.weekday()))(dt.date.fromisoformat(d))
    last = {}
    for d in sorted(set(px) & set(spy)):
        last[monday(d)] = d
    end = max(spy)
    if dt.date.fromisoformat(end).weekday() != 4:
        last.pop(monday(end), None)
    pairs = [(spy[last[w]] / spy[last[p]] - 1, px[last[w]] / px[last[p]] - 1)
             for w in sorted(last) if (p := w - dt.timedelta(days=7)) in last][-104:]
    n = len(pairs)
    if n < 26:
        return 2.0, n
    ex, ey = sum(p[0] for p in pairs) / n, sum(p[1] for p in pairs) / n
    b = (sum(p[0] * p[1] for p in pairs) / n - ex * ey) / (sum(p[0] ** 2 for p in pairs) / n - ex * ex)
    return min(3.0, max(1.0, b if n >= 52 else max(b, 2.0))), n

def path(px, dates):
    ks = sorted(px)
    at = [bisect.bisect_right(ks, d) - 1 for d in dates]
    if at[0] < 0 or (dt.date.fromisoformat(dates[0]) - dt.date.fromisoformat(ks[at[0]])).days > 10:
        return None
    return [px[ks[i]] / px[ks[at[0]]] for i in at]

def drawdown(v):
    return max(1 - v[j] / max(v[:j + 1]) for j in range(len(v)))

lines, bad = [], 0
P = {t: load(t) for t in usd}
used = {}
for s in page['scenarios']:
    sc = SC[s['id']]
    for tag, scale in (('mdd', True), ('base', False)):
        nav = [cfg['cash']] * len(sc['dates'])
        for t, w in usd.items():
            v = path(P[t], sc['dates'])
            if v is None:
                b, n = beta(P[t]) if scale else (1.0, 0)
                if scale:
                    used[t] = (b, n)
                ix, v = sc['series']['sp500'], [1.0]
                for i in range(1, len(ix)):
                    v.append(v[-1] * (1 + b * (ix[i] / ix[i - 1] - 1)))
            nav = [a + w * x for a, x in zip(nav, v)]
        got, want = drawdown(nav) * 100, s[tag] * 100
        ok = abs(got - want) < 0.005
        bad += not ok
        lines.append(f"{'一致' if ok else '不一致'}  {s['id']:10s} {'宽基×beta' if scale else '宽基 1 倍'}：独立复算 −{got:.2f}%，页面 −{want:.2f}%")
for b in page['betas']:
    t = b['name'].split()[0]
    ok = abs(used[t][0] - b['beta']) < 1e-6 and used[t][1] == b['weeks']
    bad += not ok
    lines.append(f"{'一致' if ok else '不一致'}  {t} 倍数：独立复算 {used[t][0]:.3f}（{used[t][1]} 周），页面 {b['beta']:.3f}（{b['weeks']} 周），原始估计 {b['raw']:.3f}，{b['basis']}")
text = f"价格截至 {page['pricesAsOf']}\n" + '\n'.join(lines) + '\n'
(HERE / 'outputs/verify-page.log').write_text(text, encoding='utf-8')
print(text)
raise SystemExit(bool(bad))
