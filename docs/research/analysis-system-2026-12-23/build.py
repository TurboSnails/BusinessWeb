"""把四份报告的 JSON 合成网站用的数据：src/features/playbook/data/{papers,strategies}.json。
论文按 corrections.json（独立核对后的更正）覆盖；drop 的不收。用法：python3 docs/research/analysis-system-2026-12-23/build.py"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / 'src/features/playbook/data'
load = lambda p: json.loads(p.read_text(encoding='utf-8'))
fix = load(HERE / 'corrections.json') if (HERE / 'corrections.json').exists() else {'papers': {}, 'strategies': {}}

KEEP = ('id', 'authors', 'year', 'title', 'venue', 'url', 'finding', 'caveat', 'siteRelation', 'checked')
RANK = {'secondary': 0, 'abstract': 1, 'fulltext': 2}
papers = {}
for part in 'BCD':
    for x in load(HERE / f'reports/{part}-papers.json'):
        c = fix['papers'].get(f"{part}:{x['id']}", {})
        if c.get('drop'):
            continue
        x = {**x, **c}
        key = ''.join(ch for ch in x['title'].lower() if ch.isalnum())[:60]
        if key in papers:  # 两份报告都引用的同一篇：阶段合并，保留核对更深的那条
            old = papers[key]
            stages = sorted({*old['stages'], x['stage']})
            if RANK[x['checked']] > RANK[old['checked']]:
                papers[key] = {**{k: x[k] for k in KEEP}, 'id': old['id']}
            papers[key]['stages'] = stages
        else:
            papers[key] = {**{k: x[k] for k in KEEP}, 'stages': [x['stage']]}
papers = sorted(papers.values(), key=lambda x: (x['stages'][0], x['id'].lower()))
assert len({x['id'] for x in papers}) == len(papers)

rows, avoid = [], []
for x in load(HERE / 'reports/A-strategies.json'):
    x = {**x, **fix['strategies'].get(x['id'], {})}
    if x['tier'] == 'avoid':
        avoid.append({k: x[k] for k in ('id', 'title', 'action', 'numbers', 'ledgerIds')})
    elif x['role'] != '方法核对':
        rows.append({k: x[k] for k in ('id', 'title', 'stage', 'role', 'tier', 'action', 'worksWhen', 'failsWhen', 'numbers', 'confidence', 'ledgerIds')})

OUT.mkdir(parents=True, exist_ok=True)
for name, data in (('papers', papers), ('strategies', {'rows': rows, 'avoid': avoid})):
    (OUT / f'{name}.json').write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
print(len(papers), 'papers', len(rows), 'strategies', len(avoid), 'avoid groups')
