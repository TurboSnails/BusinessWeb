"""Post hoc only. Ex-post NAVs and announcement dates must never enter a signal."""
from fetch188 import HERE,PAIRS,json,gzip
from statistics import mean

def avg(rows,k):
    return mean(x[k] for x in rows) if rows else None

def group(rows):
    return dict(n=len(rows),**{k:avg(rows,k) for k in ('edge','pick_ret','liquid_ret')})

def attribution(e,v):
    rows=[]
    for a in e:
        if not a['change'] or not a['fill']:continue
        p,b=a['pick'],a['liquid']
        x,y=a['buy'],a['sell']
        if any(d not in v[c] for c in (p,b) for d in (x,y)):continue
        r=v[p][y]/v[p][x]-v[b][y]/v[b][x]
        rows.append(dict(day=a['day'],nav=r,pricing=a['gross']-r,friction=a['edge']-a['gross'],net=a['edge']))
    return dict(n=len(rows),**{k:avg(rows,k) for k in ['nav','pricing','friction','net']},rows=rows)

def report(key,events,raw,data):
    pair=PAIRS[key]
    r=[q for q in events if q['pair']==key]
    assert all(not any(w['ex']>=r[0]['day'] for w in raw[c]['actions']['dividends']) for c in pair)
    assert all(not any(w['date']>=r[0]['day'] for w in raw[c]['actions']['splits']) for c in pair)
    dates=set();halts=set()
    for c in pair:
        seen=data[c]['notices']
        assert len(set(y[2] for y in seen))==len(seen)
        for d,s,_ in seen:
            if '估值' in s:continue
            dates.add(d)
            if '估值' not in s and ('停牌' in s or '复牌' in s):halts.add(d)
    def hit(a,days):return a['buy'] in days or a['sell'] in days
    groups=dict(all=r,warning=[a for a in r if hit(a,dates)],no_warning=[a for a in r if not hit(a,dates)],
                halt_title=[a for a in r if hit(a,halts)],no_halt_title=[a for a in r if not hit(a,halts)])
    clean=[a for a in groups['no_warning'] if a['change'] and a['fill']]
    nav={c:data[c]['nav'] for c in pair}
    prices={c:{d:float(x) for d,o,x,*_ in raw[c]['rows']} for c in pair}
    gaps=[]
    for a in r:
        if not a['change'] or not a['fill']:continue
        p,b=a['pick'],a['liquid']
        x=a['buy']
        if any(x not in nav[c] for c in pair):continue
        premium=lambda c:prices[c][x]/nav[c][x]-1
        gaps.append(dict(day=x,pick=p,selected=premium(p),default=premium(b),net=a['edge']))
    return dict(groups={k:group(v) for k,v in groups.items()},clean_changed=group(clean),
              decomposition=attribution(r,nav),entries=len(gaps),
              both_positive=sum(min(a['selected'],a['default'])>0 for a in gaps),
              lower=sum(a['selected']<a['default'] for a in gaps),
              selected_over_3=sum(a['selected']>.03 for a in gaps),premiums=gaps)
def main():
    read=lambda n:json.load(gzip.open(HERE/(n+'.json.gz')))
    events,raw,data=map(read,('events','prices','evidence'))
    z={k:report(k,events,raw,data) for k in ['nikkei','sp']}
    for k,a in z.items():
        print(k,{x:y for x,y in a.items() if x not in ('decomposition','premiums')})
        print({x:y for x,y in a['decomposition'].items() if x!='rows'})
    (HERE/'diagnosis.json').write_text(json.dumps(z,indent=2,allow_nan=False)+'\n')
if __name__=='__main__':main()
