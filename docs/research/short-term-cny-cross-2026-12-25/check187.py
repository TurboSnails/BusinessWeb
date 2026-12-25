"""Validate against other feeds without moving any holiday anchor.
Use Decimal share accounting to independently reproduce annual net edges."""
from replay187 import cn,tw,load,HOME,DIST,json
from decimal import Decimal as D
from datetime import date

def check():
    q=cn()|tw()
    audit=load(HOME/'crossfeed.json.gz')
    src=load(HOME/'twse.json.gz')
    result=json.loads((HOME/'results.json').read_text())
    out={}
    for code,r in audit.items():
        price=r['prices']
        local={k:v for k,v in q[code].items() if v and (code in DIST or k<'2017')}
        common=sorted(price.keys()&local.keys())
        stats=dict(common=len(common),missing=sorted(local.keys()-price.keys()),extra=sorted(price.keys()-local.keys()))
        for j,col in enumerate(['o','c']):
            stats[col]=[k for k in common if abs(price[k][j]-local[k][col])>.0001]
        if code in DIST:
            assert r['dividends']==DIST[code]
            ex=[]
            for key,z in src.items():
                if not key.endswith(code):continue
                for row in z['rows']:
                    if row[7].startswith('X'):
                        y,m,d=map(int,row[0].split('/'))
                        ex.append(date(y+1911,m,d).isoformat())
            assert sorted(ex)==sorted(DIST[code])
            stats['ex']=sorted(ex)
        out[code]=stats
    for code,z in result.items():
        b=z['base']
        box={}
        is_tw=code in DIST
        buy,sell=(D('.001925'),D('.002925')) if is_tw else (D('.001'),D('.001'))
        for r in z['rows']:
            y=r['start'][:4]
            if not is_tw and y>='2017':continue
            days=sorted(d for d in q[b] if d[:4]==y)
            before=[d for d in days if d<r['cny']]
            after=[d for d in days if d>r['cny']]
            a,h=before[-4],after[2]
            assert (a,h)==(r['start'],r['end'])
            missing=[]
            for c in [code,b]:
                for d in [a,h]:
                    if d in out[c]['missing'] or d in out[c]['c']:missing.append([c,d])
            # Use official prices for the independent arithmetic on every event.
            price=lambda c,d:D(str(q[c][d]['c']))
            div=lambda c:sum(D(str(q[c][d]['div'])) for d in days if a<d<=h)
            shares=price(b,a)*(1-sell)/(1+buy)/price(code,a)
            proceeds=shares*(price(code,h)*(1-sell)+div(code))
            held=price(b,h)+div(b)
            edge=(proceeds/(1+buy)-held)/price(b,a)
            assert abs(float(edge)-r['net'])<1e-12
            box[y]=dict(edge=float(edge),unmatched=missing)
        if box:out[code]['events']=box
    return out
if __name__=='__main__':
    z=check()
    (HOME/'check.json').write_text(json.dumps(z,indent=2,allow_nan=False)+'\n')
    for k,r in z.items():
        print(k,{a:b for a,b in r.items() if a!='events'},[v for v in r.get('events',{}).values() if v['unmatched']])
