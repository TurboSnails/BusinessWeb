#!/usr/bin/env python3
"""Compute only the L-066 event windows described in SPEC.md."""
import calendar
import csv
import hashlib
import json
from bisect import bisect_left
from datetime import date, datetime
from pathlib import Path
from statistics import mean, median
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
SIGNALS = RESEARCH / 'gsr-vix-bottom-2026-11-29/inputs.json'
PRICES = RESEARCH / 'sector-rotation-2026-11-26/inputs/raw/SPY_yahoo_chart.json'
SILVER = HERE / 'slv-adj-close.csv'
SITE_DATA = RESEARCH.parents[1] / 'src/features/strategy-lab/data/gsr-vix-event.json'
COST = 0.001
RULES = {
    'fixed': '固定两个月',
    'vix': 'VIX 回落，最多两个月',
    'recovery': '指数恢复，最多两个月',
    'first': '三者先到就卖',
}


def add_two_months(day):
    month_index = day.year * 12 + day.month - 1 + 2
    year, month = divmod(month_index, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def load_spy():
    payload = json.loads(PRICES.read_text())['chart']['result'][0]
    prices = payload['indicators']['adjclose'][0]['adjclose']
    zone = ZoneInfo('America/New_York')
    return {
        datetime.fromtimestamp(timestamp, zone).date().isoformat(): price
        for timestamp, price in zip(payload['timestamp'], prices, strict=True)
        if price is not None and price > 0
    }


def ranks(rows):
    ratios = [gold / silver for _, gold, silver in rows]
    return {
        day: sum(value <= ratios[i] for value in ratios[max(0, i - 2519):i + 1]) / min(i + 1, 2520)
        for i, (day, _, _) in enumerate(rows) if i >= 1259
    }


def new_signals(days, rank, vix, highs):
    active = False
    for i, day in enumerate(days):
        if day not in rank or day not in vix or day not in highs:
            continue
        triggered = vix[day] >= 30 and rank[day] >= 0.90
        if triggered and not active:
            yield i
        active = triggered


def measure(prices, buy, sell):
    peak, drawdown = 1.0, 0.0
    for i in range(buy, sell + 1):
        value = prices[i] / prices[buy] * (1 - COST)
        if i == sell:
            value *= 1 - COST
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
    return {'return': (value - 1) * 100, 'drawdown': drawdown * 100}


def event_windows(days, prices, rank, vix, spx, highs):
    events, incomplete, missing_silver = [], [], []
    previous_end = -1
    for signal in new_signals(days, rank, vix, highs):
        if signal < previous_end:
            continue
        buy = signal + 1
        if buy >= len(days):
            incomplete.append(days[signal])
            break
        expiry = add_two_months(date.fromisoformat(days[buy])).isoformat()
        end = bisect_left(days, expiry, lo=buy + 1)
        if end == len(days):
            incomplete.append(days[signal])
            break
        previous_end = end
        if None in prices['slv'][buy:end + 1]:
            missing_silver.append(days[signal])
            continue
        target = highs[days[signal]]
        vix_exit = next((i + 1 for i in range(buy, end - 1) if days[i] in vix and vix[days[i]] < 25), end)
        recovery = next((i + 1 for i in range(buy, end - 1) if days[i] in spx and spx[days[i]] >= target), end)
        first = min(vix_exit, recovery)
        reason = (
            '到期' if first == end else
            'VIX 回落与指数恢复' if vix_exit == recovery else
            'VIX 回落' if first == vix_exit else '指数恢复'
        )
        exits = {}
        for rule, sell in zip(RULES, (end, vix_exit, recovery, first), strict=True):
            slv = measure(prices['slv'], buy, sell)
            spy = measure(prices['spy'], buy, sell)
            exits[rule] = {
                'sell': days[sell], 'sessions': sell - buy, 'slv': slv, 'spy': spy,
                'excess': slv['return'] - spy['return'],
            }
        events.append({
            'signal': days[signal], 'buy': days[buy], 'vix': vix[days[signal]],
            'ratioPercentile': rank[days[signal]] * 100, 'recoveryTarget': target,
            'firstExitReason': reason, 'exits': exits,
        })
    return {'events': events, 'incomplete': incomplete, 'missingSilver': missing_silver}


def asset_metrics(rows, symbol):
    returns = [row[symbol]['return'] for row in rows]
    drawdowns = [row[symbol]['drawdown'] for row in rows]
    return {
        'mean': mean(returns), 'median': median(returns), 'worst': min(returns),
        'wins': sum(ret > 0 for ret in returns), 'meanDrawdown': mean(drawdowns),
        'worstDrawdown': min(drawdowns),
    }


def summarize(events, rule):
    rows = [event['exits'][rule] for event in events]
    differences = sorted(row['excess'] for row in rows)
    return {
        'n': len(rows), 'medianSessions': median(row['sessions'] for row in rows),
        'slv': asset_metrics(rows, 'slv'), 'spy': asset_metrics(rows, 'spy'),
        'meanExcess': mean(differences), 'medianExcess': median(differences),
        'silverWins': sum(value > 0 for value in differences),
        'meanExcludingBest': mean(differences[:-1]) if len(differences) > 1 else None,
    }


def main():
    series = json.loads(SIGNALS.read_text())['daily']
    vix = dict(series['vix'])
    spx_rows = series['spx']
    spx = dict(spx_rows)
    gold_rank = ranks(series['gsrYahoo'])
    spy = load_spy()
    with SILVER.open(newline='') as handle:
        silver = {row['date']: float(row['adj_close']) for row in csv.DictReader(handle)}
    start = max(min(spy), min(gold_rank), min(vix), min(spx))
    cutoff = min(max(spy), max(series['gsrYahoo'])[0], max(vix), max(spx))
    days = sorted(day for day in spy if start <= day <= cutoff)
    prices = {'spy': [spy[day] for day in days], 'slv': [silver.get(day) for day in days]}
    highs = {day: max(price for _, price in spx_rows[i - 63:i]) for i, (day, _) in enumerate(spx_rows) if i >= 63}
    cohort = event_windows(days, prices, gold_rank, vix, spx, highs)
    summaries = [
        {'id': rule, 'label': label, **summarize(cohort['events'], rule)}
        for rule, label in RULES.items()
    ]
    result = {
        'ledger': 'L-066', 'start': days[0], 'end': days[-1], 'summaries': summaries, **cohort,
        'inputs': {str(path.relative_to(RESEARCH.parents[1])): hashlib.sha256(path.read_bytes()).hexdigest()
                   for path in (SIGNALS, PRICES, SILVER)},
    }
    SITE_DATA.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(f'{days[0]} → {days[-1]}, {len(cohort["events"])} paired windows')
    for row in summaries:
        print(row)
    print('Excluded:', cohort['incomplete'], cohort['missingSilver'])


if __name__ == '__main__':
    main()
