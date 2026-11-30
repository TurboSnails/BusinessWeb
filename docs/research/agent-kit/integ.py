"""通用接入：python3 integ.py spec.json  —— spec: [{L, dir, pos:'before'|'after', anchor, map:[[row,mkt,s,text,replace_substr|null]], summary_after:'L-0xx'}]"""
import re,sys,json
R='docs/research/'
specs=json.load(open(sys.argv[1]))
blocks=lambda t: re.findall(r'```[a-z]*\n(.*?)```',t,re.S)
def norm(b,ind_to='  '):
    lines=b.rstrip('\n').split('\n'); ind=len(lines[0])-len(lines[0].lstrip())
    b='\n'.join((ind_to+l[ind:]) if l.strip() else l for l in lines)
    return b if b.rstrip().endswith(',') else b.rstrip()+','
lab=open('src/pages/StrategyLab.tsx').read(); summ=open('src/features/strategy-lab/data/strategy-summary.ts').read()
site=open('src/data/siteUpdates.ts').read(); led=open(R+'LEDGER.md').read(); rm=open('src/features/strategy-lab/data/research-map.ts').read()
for sp in specs:
    L=sp['L']; t=open(f"{R}{sp['dir']}/INTEGRATION.md").read(); B=blocks(t)
    _e=[l.strip() for b in B for l in b.split('\n') if l.strip().startswith("{ id: 'lab-")][0]
    _c=re.search(r'Component: (\w+)',_e).group(1)
    imp=f"import {_c} from '../features/strategy-lab/{_c}'"
    anchorimp="import StrategyOptimizeStudy from '../features/strategy-lab/StrategyOptimizeStudy'\n"
    if imp not in lab: lab=lab.replace(anchorimp,anchorimp+imp+'\n',1)
    entry=[l.strip() for b in B for l in b.split('\n') if l.strip().startswith("{ id: 'lab-")][0]
    lines=lab.split('\n'); idx=[i for i,l in enumerate(lines) if l.startswith(f"  {{ id: '{sp['anchor']}',")]
    assert len(idx)==1,(L,sp['anchor']); lines.insert(idx[0]+(0 if sp['pos']=='before' else 1),'  '+entry); lab='\n'.join(lines)
    sb=norm([b for b in B if f"id: '{L}'" in b][0])
    k=summ.index(f"    id: '{sp.get('summary_after','L-078')}',"); end=summ.index('\n  },\n',k)+len('\n  },\n'); summ=summ[:end]+sb+'\n'+summ[end:]
    st=norm([b for b in B if 'href:' in b and 'description:' in b][0])
    a="export const SITE_UPDATES: readonly SiteUpdate[] = [\n"; site=site.replace(a,a+st+'\n',1)
    row=[l.rstrip() for l in t.split('\n') if l.startswith(f'| {L} ')][0]
    prev=sorted([m for m in re.findall(r'^\| (L-\d{3}) \|',led,re.M) if m<L])[-1]
    i=led.index(f'| {prev} |'); j=led.index('\n',i); led=led[:j+1]+row+'\n'+led[j+1:]
    for no,mkt,s,text,rep in sp.get('map',[]):
        st_=rm.index(f'no: {no}, name:'); e=rm.find(f'no: {no+1}, name:',st_); e=len(rm) if e<0 else e; blk=rm[st_:e]
        cell="{ s: '%s', text: '%s' }"%(s,text)
        m=re.search(rf"\n    {mkt}: \[(\{{[^\n]*\}})\],\n",blk)
        if m:
            old=m.group(1); keep=[] if (rep and rep in old) or '没有做过' in old else [old]
            blk=blk[:m.start()]+f"\n    {mkt}: [\n"+''.join(f"      {c},\n" for c in keep+[cell])+"    ],\n"+blk[m.end():]
        else:
            m=re.search(rf"\n    {mkt}: \[\n(.*?)\n    \],\n",blk,re.S); assert m,(no,mkt)
            inner=m.group(1)
            if rep: inner='\n'.join(l for l in inner.split('\n') if rep not in l)
            blk=blk[:m.start(1)]+inner+f"\n      {cell},"+blk[m.end(1):]
        rm=rm[:st_]+blk+rm[e:]
open('src/pages/StrategyLab.tsx','w').write(lab); open('src/features/strategy-lab/data/strategy-summary.ts','w').write(summ)
open('src/data/siteUpdates.ts','w').write(site); open(R+'LEDGER.md','w').write(led); open('src/features/strategy-lab/data/research-map.ts','w').write(rm)
print('ok')
