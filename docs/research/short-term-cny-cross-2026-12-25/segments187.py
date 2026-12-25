"""Post-result attribution only. Decompose original gross post-open differential.
Each change uses the same denominator so the daily pieces add exactly."""
from replay187 import HOME,cn,tw,describe,json,statistics
def split(q,days,k):
    r=[q[d] for d in days[k:k+7]]
    prior=sum(v['div'] for v in r[1:5])
    denom=r[4]['o']+prior
    return [(r[4]['c']-r[4]['o'])/denom]+[(r[i]['c']+r[i]['div']-r[i-1]['c'])/denom for i in [5,6]]

def attribution():
    q=cn()|tw()
    out={}
    for code,z in json.loads((HOME/'results.json').read_text()).items():
        b,t=q[z['base']],q[code]
        years=[]
        for r in z['rows']:
            days=sorted(d for d in b if d[:4]==r['cny'][:4])
            k=days.index(r['start'])
            def diff(k):
                return [x-y for x,y in zip(split(t,days,k),split(b,days,k))]
            a=diff(k)
            assert abs(sum(a)-r['segments'][2])<1e-12
            ref=[diff(k+int(j)) for j in r['controls']]
            y=dict(resume=r['resume'],first=a[0],second=a[1],third=a[2],
                   rest=sum(a[1:]),post=sum(a),volume=t[r['resume']]['vol'],
                   ordinary=statistics.mean(sum(v) for v in ref),
                   ordinary_first=statistics.mean(v[0] for v in ref),
                   ordinary_rest=statistics.mean(sum(v[1:]) for v in ref))
            y['excess']=y['post']-y['ordinary']
            years.append(y)
        stats={name:describe(a[name] for a in years) for name in years[0] if name not in ('volume','resume')}
        stats['drop2']=describe(sorted(a['post'] for a in years)[:-2])
        if code=='0051':
            stats['high_volume']=describe(y['post'] for y in years if y['volume']>=100000)
        out[code]=dict(years=years,stats=stats)
    return out
if __name__=='__main__':
    data=attribution()
    (HOME/'segments.json').write_text(json.dumps(data,indent=2,allow_nan=False)+'\n')
    for c,z in data.items():print(c,{k:[round(x['mean']*100,3),x['wins'],x['n']] for k,x in z['stats'].items()})
