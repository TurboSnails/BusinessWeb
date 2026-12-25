"""Join exact dates and report types. Never infer publication time from notice date."""
import csv, gzip, json, re, hashlib
from datetime import datetime, timedelta
from collections import defaultdict, Counter
from pathlib import Path
HERE = Path(__file__).resolve().parent
COL = {'03':'一季度','06':'半年度','09':'三季度','12':'年度'}

def classify(raw, row):
    try:
        stamp = datetime.strptime(raw[:19], '%Y-%m-%d %H:%M:%S')
    except (ValueError, TypeError):
        return 'missing'
    cut = lambda k: datetime.fromisoformat(row[k]+' 09:15')
    if not (stamp.hour or stamp.minute or stamp.second) or stamp < cut('announce_date')-timedelta(days=15):
        return 'suspect'
    if stamp < cut('day'): return 'early'
    if stamp < cut('buy'): return 'between'
    return 'late'

def match(row, docs):
    period = row['report_period']
    col = COL[period[5:7]]+'报告全文'
    found = [d for d in docs if col in d[5] and period[:4] in d[4] and not
             re.search('修订|更正|更新|补充|修改|摘要|英文|取消|更改|校正|纠正|作废|撤销',d[4])]
    if len(found)!=1:
        return dict(article='',time='',title='',record='ambiguous' if found else 'absent')
    _, art, _, stamp, title, _ = found[0]
    return dict(article=art,time=stamp,title=title,record=classify(stamp,row))

def build():
    idx = defaultdict(dict)
    for batch in json.loads(gzip.decompress((HERE/'notices.json.gz').read_bytes())):
        for d in batch['docs']:
            for code in d[0]:
                idx[code,d[2]][d[1]]=d
    with (HERE/'roster.csv').open() as f:
        rows = [r | match(r,idx[r['code'],r['announce_date']].values()) for r in csv.DictReader(f)]
    assert len(rows)==len({(r['code'],r['day']) for r in rows})==1063
    return rows

def sample(rows):
    groups=defaultdict(list)
    for r in rows: groups[r['day'][:4]].append(r)
    key=lambda r: hashlib.sha256((r['code']+'|'+r['day']).encode()).hexdigest()
    return [r for g in groups.values() for r in sorted(g,key=key)[:2]]

if __name__=='__main__':
    rows=build()
    print(Counter(r['record'] for r in rows))
    print([(r['code'],r['report_period'],r['day']) for r in rows if not r['article']][:12])
    print(Counter(r['time'][:4] for r in rows if r['record']=='late'))
