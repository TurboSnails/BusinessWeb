#!/usr/bin/env python3
"""L-060 第 1 阶段：冻结输入（只整理已下载数据，不计算任何收益）。

来源（原始文件见 data-raw/gsr-vix/SOURCES.md，校验值在此重算并写入 inputs.json）：
- data-raw/gsr-vix/raw/worldbank_CMO-Historical-Data-Monthly.xlsx  世界银行 Pink Sheet 金、银月均价 1960-01 起
- data-raw/gsr-vix/raw/yahoo_GC=F.json、yahoo_SI=F.json             Yahoo COMEX 金、银连续合约日收盘 2000-08 起（只作核对）
- data-raw/gsr-vix/raw/fred_VIXCLS.csv、fred_VXOCLS.csv             VIX 1990 起、VXO 1986–2021
- data-raw/macro-posture-daily/spx-daily.json                        标普 500 价格指数日收盘 1950 起（站内已入库）

输出 inputs.json：
- daily.spx  = [日期, 标普收盘]（1960 起）
- daily.vix / daily.vxo = [日期, 收盘]
- daily.gsrYahoo = [日期, 金, 银]（两边都有收盘的交易日）
- monthly.wb = [YYYY-MM, 金, 银]（世界银行月均价）
用法：research-py/.venv/bin/python -I docs/research/gsr-vix-bottom-2026-11-29/build_inputs.py
"""
import csv
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = ROOT / 'data-raw/gsr-vix/raw'
SRC = {
    'worldbank': RAW / 'worldbank_CMO-Historical-Data-Monthly.xlsx',
    'yahooGold': RAW / 'yahoo_GC=F.json',
    'yahooSilver': RAW / 'yahoo_SI=F.json',
    'vix': RAW / 'fred_VIXCLS.csv',
    'vxo': RAW / 'fred_VXOCLS.csv',
    'spx': ROOT / 'data-raw/macro-posture-daily/spx-daily.json',
}


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def fred(p):
    out = []
    with p.open() as f:
        r = csv.reader(f)
        next(r)
        for d, v in r:
            if v not in ('', '.'):
                out.append([d, float(v)])
    return out


def yahoo(p):
    res = json.loads(p.read_text())['chart']['result'][0]
    from zoneinfo import ZoneInfo
    tz = ZoneInfo(res['meta'].get('exchangeTimezoneName', 'America/New_York'))
    out = {}
    for t, c in zip(res['timestamp'], res['indicators']['quote'][0]['close']):
        if c is None:
            continue
        d = dt.datetime.fromtimestamp(t, tz).date().isoformat()
        out[d] = c
    return out


def worldbank(p):
    import openpyxl  # 只在本脚本用；research-py 虚拟环境里有
    wb = openpyxl.load_workbook(p, read_only=True, data_only=True)
    rows = list(wb['Monthly Prices'].iter_rows(values_only=True))
    hdr = next(i for i, r in enumerate(rows[:12]) if r and 'Gold' in [str(x) for x in r])
    h = [str(x) for x in rows[hdr]]
    g, s = h.index('Gold'), h.index('Silver')
    out = []
    for r in rows[hdr + 1:]:
        k = str(r[0] or '')
        if len(k) == 7 and k[4] == 'M' and isinstance(r[g], (int, float)) and isinstance(r[s], (int, float)):
            out.append([f'{k[:4]}-{k[5:]}', float(r[g]), float(r[s])])
    updated = next((str(r[0]) for r in rows[:6] if r and str(r[0]).startswith('Updated')), None)
    return out, updated


wbRows, wbUpdated = worldbank(SRC['worldbank'])
gold, silver = yahoo(SRC['yahooGold']), yahoo(SRC['yahooSilver'])
spx = [r for r in json.loads(SRC['spx'].read_text())['rows'] if r[0] >= '1960-01-01']
out = {
    'note': 'L-060 冻结输入：只整理已下载数据，不含任何收益计算。',
    'sources': {k: {'path': str(p.relative_to(ROOT)), 'sha256': sha(p)} for k, p in SRC.items()},
    'worldbankUpdated': wbUpdated,
    'daily': {
        'spx': spx,
        'vix': fred(SRC['vix']),
        'vxo': fred(SRC['vxo']),
        'gsrYahoo': [[d, gold[d], silver[d]] for d in sorted(set(gold) & set(silver))],
    },
    'monthly': {'wb': wbRows},
}
(HERE / 'inputs.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print('inputs.json:', 'wb', wbRows[0][0], '→', wbRows[-1][0], len(wbRows), '| spx', spx[0][0], '→', spx[-1][0],
      '| vix', out['daily']['vix'][0][0], '→', out['daily']['vix'][-1][0], '| vxo', out['daily']['vxo'][0][0], '→',
      out['daily']['vxo'][-1][0], '| yahoo gsr', out['daily']['gsrYahoo'][0][0], '→', out['daily']['gsrYahoo'][-1][0],
      len(out['daily']['gsrYahoo']), file=sys.stderr)
