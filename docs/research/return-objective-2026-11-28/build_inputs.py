#!/usr/bin/env python3
"""RETURN-OBJECTIVE 2026-11-28：冻结美股输入（只复制已有数据，不计算业绩）。

来源（全部是仓库内已有文件）：
- public/data/macro-posture.json          → v2.2 月度最终档位 timeline（1973-01 至 2026-10）、页面变体业绩（用于复现核对）
- docs/research/robustness-2026-11-25/inputs.json → 生产代码 monthlyReturns(panel) 导出的月收益（标普月均价涨跌 + 股息率 / 12）、
                                                     3 个月国库券月收益、标普月均价
- public/data/macro-posture-daily.json    → 标普日收盘与逐日最终档位（1973-01-02 至 2026-11-27）

写出 inputs.json，之后 run.py 只读它，可离线复现。
用法：python3 docs/research/return-objective-2026-11-28/build_inputs.py
"""
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = {
    'macro': ROOT / 'public/data/macro-posture.json',
    'robustness': ROOT / 'docs/research/robustness-2026-11-25/inputs.json',
    'daily': ROOT / 'public/data/macro-posture-daily.json',
}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


macro = json.loads(SRC['macro'].read_text())
rob = json.loads(SRC['robustness'].read_text())
daily = json.loads(SRC['daily'].read_text())

tiers = {t['id']: t['equityShare'] for t in macro['tiers']}
order = [t['id'] for t in macro['tiers']]
out = {
    'note': '冻结输入：只复制已有数据。monthly.timeline = 页面 v2.2 月末最终档位；monthly.returns = [月份, 标普含息月收益, 现金月收益]；'
            'monthly.price = 标普月均价；daily.rows = [日期, 标普收盘, 最终档位编号]（编号顺序见 tierOrder）。',
    'sources': {k: {'path': str(p.relative_to(ROOT)), 'sha256': sha(p)} for k, p in SRC.items()},
    'macroGeneratedAt': macro['generatedAt'],
    'ruleVersion': macro['ruleVersion'],
    'tierOrder': order,
    'equityShare': tiers,
    'pageVariants': macro['backtest']['variants'],
    'executionLagMonths': 2,
    'monthly': {
        'timeline': [[r['d'], r['final']] for r in macro['backtest']['timeline']],
        'returns': [r for r in rob['returns'] if r[0] >= '1972-01'],
        'price': [p for p in rob['price'] if p[0] >= '1971-12'],
    },
    'daily': {
        'generatedAt': daily['generatedAt'],
        'rows': [[r[0], r[1], r[3]] for r in daily['rows']],
    },
}
(HERE / 'inputs.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
print('inputs.json written:', len(out['monthly']['timeline']), 'months,', len(out['daily']['rows']), 'days')
