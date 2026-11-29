#!/usr/bin/env python3
"""L-068: compare a 50/50 SPY + SLV basket with SPY inside the L-066 event windows (see SPEC.md)."""
import csv
import hashlib
import importlib.util
import json
from bisect import bisect_left
from datetime import date
from pathlib import Path
from statistics import mean, median

HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
ROOT = RESEARCH.parents[1]
SITE_DATA = ROOT / 'src/features/strategy-lab/data/gsr-half-silver.json'

spec = importlib.util.spec_from_file_location('l066', RESEARCH / 'gsr-vix-event-2026-11-29/run.py')
l066 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(l066)
COST = l066.COST
RULES = l066.RULES
WEIGHTS = (0.0, 0.25, 0.5, 0.75, 1.0)


def basket(prices, other, weight, buy, sell):
    """Net return and close-to-close drawdown of a buy-and-hold basket: (1-weight) SPY + weight other."""
    peak, drawdown, value = 1.0, 0.0, 1.0
    for i in range(buy, sell + 1):
        value = ((1 - weight) * prices[i] / prices[buy] + weight * other[i] / other[buy]) * (1 - COST)
        if i == sell:
            value *= 1 - COST
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
    return {'return': (value - 1) * 100, 'drawdown': drawdown * 100}


def signals(days, test):
    active = False
    for i, day in enumerate(days):
        state = test(day)
        if state is None:
            continue
        if state and not active:
            yield i
        active = state


def windows(days, starts, prices, vix, spx, highs):
    out, previous_end = [], -1
    for signal in starts:
        if signal < previous_end:
            continue
        buy = signal + 1
        expiry = l066.add_two_months(date.fromisoformat(days[buy])).isoformat()
        end = bisect_left(days, expiry, lo=buy + 1)
        if end == len(days):
            break
        previous_end = end
        if any(p is None for p in prices['slv'][buy:end + 1]):
            continue
        vix_exit = next((i + 1 for i in range(buy, end - 1) if days[i] in vix and vix[days[i]] < 25), end)
        recovery = next((i + 1 for i in range(buy, end - 1) if days[i] in spx and spx[days[i]] >= highs[days[signal]]), end)
        out.append({'signal': signal, 'buy': buy,
                    'sells': dict(zip(RULES, (end, vix_exit, recovery, min(vix_exit, recovery)), strict=True))})
    return out


def describe(rows, key):
    returns = [r[key]['return'] for r in rows]
    drawdowns = [r[key]['drawdown'] for r in rows]
    return {'mean': mean(returns), 'median': median(returns), 'worst': min(returns), 'best': max(returns),
            'wins': sum(v > 0 for v in returns), 'meanDrawdown': mean(drawdowns), 'worstDrawdown': min(drawdowns)}


def compare(rows):
    diffs = sorted(r['half']['return'] - r['spy']['return'] for r in rows)
    return {'n': len(rows), 'half': describe(rows, 'half'), 'spy': describe(rows, 'spy'), 'slv': describe(rows, 'slv'),
            'meanExcess': mean(diffs), 'medianExcess': median(diffs), 'halfWins': sum(d > 0 for d in diffs),
            'meanExcludingBest': mean(diffs[:-1])}


def verdict(row):
    ok = (row['meanExcess'] > 0 and row['medianExcess'] > 0 and row['halfWins'] * 2 > row['n']
          and row['meanExcludingBest'] > 0 and row['half']['meanDrawdown'] >= row['spy']['meanDrawdown'])
    return '历史占优，待确认' if ok else '不占优'


def main():
    series = json.loads(l066.SIGNALS.read_text())['daily']
    vix = dict(series['vix'])
    spx_rows = series['spx']
    spx = dict(spx_rows)
    rank = l066.ranks(series['gsrYahoo'])
    gold = {d: g for d, g, _ in series['gsrYahoo']}
    spy = l066.load_spy()
    with l066.SILVER.open(newline='') as handle:
        silver = {row['date']: float(row['adj_close']) for row in csv.DictReader(handle)}
    start = max(min(spy), min(rank), min(vix), min(spx))
    cutoff = min(max(spy), max(series['gsrYahoo'])[0], max(vix), max(spx))
    days = sorted(d for d in spy if start <= d <= cutoff)
    last_gold, gold_px = None, []
    for d in days:
        last_gold = gold.get(d, last_gold)
        gold_px.append(last_gold)
    prices = {'spy': [spy[d] for d in days], 'slv': [silver.get(d) for d in days], 'gold': gold_px}
    highs = {d: max(p for _, p in spx_rows[i - 63:i]) for i, (d, _) in enumerate(spx_rows) if i >= 63}

    def has(d):
        return d in rank and d in vix and d in highs

    tests = {
        'both': lambda d: (vix[d] >= 30 and rank[d] >= 0.90) if has(d) else None,
        'vix': lambda d: vix[d] >= 30 if has(d) else None,
        'gsr': lambda d: rank[d] >= 0.90 if has(d) else None,
    }
    cohorts = {k: windows(days, signals(days, t), prices, vix, spx, highs) for k, t in tests.items()}

    def rows_for(cohort, rule, other='slv', weight=0.5):
        out = []
        for w in cohort:
            b, s = w['buy'], w['sells'][rule]
            out.append({'half': basket(prices['spy'], prices[other], weight, b, s),
                        'spy': basket(prices['spy'], prices['slv'], 0.0, b, s),
                        'slv': basket(prices['spy'], prices['slv'], 1.0, b, s)})
        return out

    main_rows = {rule: compare(rows_for(cohorts['both'], rule)) for rule in RULES}
    events = []
    for w in cohorts['both']:
        exits = {}
        for rule in RULES:
            b, s = w['buy'], w['sells'][rule]
            half = basket(prices['spy'], prices['slv'], 0.5, b, s)
            spy_r = basket(prices['spy'], prices['slv'], 0.0, b, s)
            slv_r = basket(prices['spy'], prices['slv'], 1.0, b, s)
            exits[rule] = {'sell': days[s], 'sessions': s - b, 'half': half, 'spy': spy_r, 'slv': slv_r,
                           'excess': half['return'] - spy_r['return']}
        events.append({'signal': days[w['signal']], 'buy': days[w['buy']], 'vix': vix[days[w['signal']]], 'exits': exits})

    weight_grid = []
    for rule in RULES:
        for weight in WEIGHTS:
            rows = rows_for(cohorts['both'], rule, weight=weight)
            weight_grid.append({'rule': rule, 'weight': weight, **describe(rows, 'half'),
                                'meanExcess': mean(r['half']['return'] - r['spy']['return'] for r in rows)})
    explore = {
        'vixOnly': compare(rows_for(cohorts['vix'], 'first')),
        'gsrOnly': compare(rows_for(cohorts['gsr'], 'first')),
        'gold': compare(rows_for(cohorts['both'], 'first', other='gold')),
    }
    result = {
        'ledger': 'L-068', 'start': days[0], 'end': days[-1], 'rules': RULES,
        'summaries': [{'id': r, 'label': RULES[r], **main_rows[r]} for r in RULES],
        'verdict': verdict(main_rows['first']), 'events': events, 'weightGrid': weight_grid, 'explore': explore,
        'inputs': {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest()
                   for p in (l066.SIGNALS, l066.PRICES, l066.SILVER)},
    }
    SITE_DATA.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(days[0], '→', days[-1], len(events), 'windows; verdict:', result['verdict'])
    for r in result['summaries']:
        print(f"{r['label']:<14} H {r['half']['mean']:+6.2f}% S {r['spy']['mean']:+6.2f}% L {r['slv']['mean']:+6.2f}% | "
              f"H-S mean {r['meanExcess']:+.2f} med {r['medianExcess']:+.2f} wins {r['halfWins']}/{r['n']} exBest {r['meanExcludingBest']:+.2f} | "
              f"DD H {r['half']['meanDrawdown']:.2f} S {r['spy']['meanDrawdown']:.2f} worst H {r['half']['worst']:.2f} S {r['spy']['worst']:.2f}")
    for e in events:
        f = e['exits']['first']
        print(e['signal'], f['sell'], f"H {f['half']['return']:+6.2f} S {f['spy']['return']:+6.2f} L {f['slv']['return']:+6.2f}")
    for g in weight_grid:
        if g['rule'] in ('first', 'fixed'):
            print(g['rule'], g['weight'], f"mean {g['mean']:+.2f} worst {g['worst']:+.2f} dd {g['meanDrawdown']:.2f} worstDD {g['worstDrawdown']:.2f}")
    for k, v in explore.items():
        print(k, v['n'], f"H {v['half']['mean']:+.2f} S {v['spy']['mean']:+.2f} ex {v['meanExcess']:+.2f} med {v['medianExcess']:+.2f} wins {v['halfWins']}")


if __name__ == '__main__':
    main()
