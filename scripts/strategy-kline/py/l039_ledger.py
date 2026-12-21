"""L-039 比特币 200 日均线：用原研究 run.py 的函数导出逐笔与净值。
行情不用 data-raw 里的 118 个原始响应（不入库），改用 recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json 冻结的
5,580 行 [日, 开, 收, 量]（字符串，与原响应逐字符串相等），映射成原 Bar，然后调用与 run.py 相同的
trend → make_tape → signals(lag=1) → spot(audit=True)（compare() 内部同一路径），得到 K1、B0、M 的逐笔和日净值。
旧史 2012-03-05 至 2018-01-01 与复现期 2018-01-01 至 2026-11-26 各自起算。结果以 JSON 写到标准输出。
用法（仓库根目录）：research-py/.venv/bin/python -I scripts/strategy-kline/py/l039_ledger.py
"""
import importlib.util
import json
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('l039run', ROOT / 'docs/research/crypto-trend-2026-11-27/run.py')
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)

FROZEN = ROOT / 'docs/research/recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json'


def load_bars():
    rows = json.loads(FROZEN.read_text())['rows']
    return {R.date.fromisoformat(d): R.Bar(R.number(o), Decimal(c), float(v)) for d, o, c, v in rows}


def pack(res, tape):
    """spot(audit=True) 的结果 → 日净值（UTC 日开盘估值）与逐笔"""
    daily = res['daily']
    nav = [[row['date'], row['equityBeforeTrade']] for row in daily]
    nav.append([tape.dates[-1].isoformat(), daily[-1]['equityAtNextOpen']])
    keep = ('side', 'date', 'dueDate', 'target', 'open', 'execution', 'quantity', 'fee', 'cashFlow', 'cost', 'turnover', 'signalDay', 'trend', 'ma200', 'order')
    ledger = [{k: t[k] for k in keep if k in t} for t in res['ledger']]
    metrics = {k: v for k, v in res.items() if k not in ('daily', 'ledger')}
    weights = [[row['date'], row['weight']] for row in daily]
    return dict(metrics=metrics, nav=nav, ledger=ledger, weights=weights)


def segment(btc, state, start, end):
    tape = R.make_tape(start, end, btc, {}, 'BTCUSD')
    c = R.compare(tape, state)
    assert 'verdict' not in c, c.get('verdict')
    out = dict(coverage=c['coverage'], deltas=c['deltas'], gates=c['gates'], K1=pack(c['K1'], tape), B0=pack(c['B0'], tape), M=pack(c['M'], tape))
    out['M']['weight'] = c['M']['weight']
    ma = [[d.isoformat(), state[d][1]] for d in tape.dates if state.get(d, (None, None))[1] is not None]
    out['ma200'] = ma
    return out


def main():
    btc = load_bars()
    state = R.trend(btc)
    res = dict(
        frozen=str(FROZEN.relative_to(ROOT)),
        legacy=segment(btc, state, R.OLD, R.REPLAY),
        replay=segment(btc, state, R.REPLAY, R.END),
    )
    json.dump(res, sys.stdout, allow_nan=False)


if __name__ == '__main__':
    main()
