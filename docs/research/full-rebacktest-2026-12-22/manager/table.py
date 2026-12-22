"""把三份 results.json 汇成一张总表。用法：python3 -I manager/table.py [cn us alt]"""
import json, sys, os
here=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
pc=lambda v:'   —  ' if v is None else f'{v*100:6.2f}'
def g(d,*k):
    for x in k:
        if not isinstance(d,dict): return None
        d=d.get(x)
    return d
for w in (sys.argv[1:] or ['us','cn','alt']):
    d=json.load(open(f'{here}/{w}/results.json')); d=d if isinstance(d,list) else d.get('items',d)
    print('==',w,'| 策略 年化/回撤 | 基准 | 差 | 同平均仓位 差/判定 | 成本2x | 分段判定')
    for x in d:
        s,b,e=x['strategy'],x['benchmark'],x.get('same_exposure') or {}
        seg=' '.join(f"{k}:{pc(v.get('d_cagr')).strip()}/{pc(v.get('d_mdd')).strip()}{'✓' if v.get('pass') else '✗'}" for k,v in (x.get('segments') or {}).items() if isinstance(v,dict))
        c2=x.get('cost2x') or {}
        print(f"{x['id'][:26]:26}|{pc(s['cagr'])}/{pc(s['mdd'])}|{pc(b['cagr'])}/{pc(b['mdd'])}|{pc(x['d_cagr'])}/{pc(x['d_mdd'])} {'过' if x['pass'] else '不过'}|{pc(e.get('d_cagr'))}/{pc(e.get('d_mdd'))} {e.get('pass')}|{pc(c2.get('cagr'))}|{seg}")
