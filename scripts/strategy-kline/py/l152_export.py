"""L-152 红利低波＋四宽基：用原研究 run.py 的 leg / frame / simulate 导出逐日输入与引擎输出（只读）。
run.py 的写文件只在 main() 里，import 不触发（已核对 git status docs 无变化）。
导出：四个子账户（510300/510500/512100/159915）各自的日期、规则④持仓、复权开收、原始开收；
      窗口（2020-01-02 起，成本 0.1%，base：红利低波 50% + 四子账户各 12.5%、不再平衡）内的 frame 与引擎 base/lvHold/hold/timing/lv 净值和股票总暴露；
      512890 的 OHLC（原价与比例复权）。
用法（仓库根目录）：research-py/.venv/bin/python -I scripts/strategy-kline/py/l152_export.py  → stdout JSON
"""
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'docs/research/execution-audit-cn-2026-11-30'))  # run.py 自己会再插一次，等价
spec = importlib.util.spec_from_file_location('l152run', ROOT / 'docs/research/lowvol-broad-2026-12-16/run.py')
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)

COST = .001
start = R.first_on_or_after('2020-01-01')
end = R.LV.index[-1]
navs, expo = R.series(start, end, COST)
f = R.frame(start, end, COST, 'cash')

legs = {}
for k, code in enumerate(R.CODES):
    dates, op, close = R.prices(R.RAW, code)
    raw = R.RAW[code + '_fqt0']
    nav, pos = R.LEGS[(COST, 'cash')][k]
    assert [str(d.date()) for d in nav.index] == list(dates)
    legs[code] = {
        'dates': list(dates), 'pos': [int(x) for x in pos.to_numpy()], 'nav': [float(x) for x in nav.to_numpy()],
        'adjOpen': [float(x) for x in op], 'adjClose': [float(x) for x in close],
        'rawOpen': [float(r[1]) for r in raw], 'rawClose': [float(r[2]) for r in raw],
    }

lv = R.E.ETF['512890']
lv_rows = [{
    'date': str(d), 'rawO': float(lv.o[i]), 'rawH': float(lv.h[i]), 'rawL': float(lv.l[i]), 'rawC': float(lv.c[i]), 'vol': float(lv.v[i]),
    'po': float(lv.Po[i]), 'ph': float(lv.Ph[i]), 'pl': float(lv.Pl[i]), 'pc': float(lv.Pc[i]),
} for i, d in enumerate(lv.dates)]

out = {
    'start': str(start.date()), 'end': str(end.date()), 'cost': COST,
    'frame': {
        'dates': [str(d.date()) for d in f.index],
        't': {c: [float(x) for x in f[f't{k}'].to_numpy()] for k, c in enumerate(R.CODES)},
        'p': {c: [int(x) for x in f[f'p{k}'].to_numpy()] for k, c in enumerate(R.CODES)},
        'h': {c: [float(x) for x in f[f'h{k}'].to_numpy()] for k, c in enumerate(R.CODES)},
        'lv': [float(x) for x in f['lv'].to_numpy()],
    },
    'engine': {
        'base': [float(x) for x in navs['base'].to_numpy()], 'expo': [float(x) for x in expo],
        'lvHold': [float(x) for x in navs['lvHold'].to_numpy()], 'hold': [float(x) for x in navs['hold'].to_numpy()],
        'timing': [float(x) for x in navs['timing'].to_numpy()], 'lv': [float(x) for x in navs['lv'].to_numpy()],
    },
    'legs': legs, 'lv512890': lv_rows,
    'bull': {d: bool(v) for d, v in R.BULL.items()},
    'etfSha256': R.hashlib.sha256((R.R / 'trend-offense-cn-2026-11-30/inputs-etf.json.gz').read_bytes()).hexdigest(),
}
json.dump(out, sys.stdout, ensure_ascii=False, allow_nan=False)
