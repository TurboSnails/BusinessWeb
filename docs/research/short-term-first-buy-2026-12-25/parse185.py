"""Pre-return PDF extraction: cross-check amount/qty against the reported range."""
import re,json,hashlib,gzip
from datetime import date,timedelta
from fetch185 import HERE,CACHE,keep

def included(r):
    return bool(keep(r['title']) and re.match('^(60|68|00|30)[0-9]{4}$',r['code']) and
                not re.search('B股|H股|境外|已取消|更新|撤销|作废',r['title'],re.I))

def chosen(key):
    return int(hashlib.sha256(key.encode()).hexdigest()[:2],16)<32

def records(final=True):
    blocks=json.loads(gzip.decompress((HERE/'titles.json.gz').read_bytes())) if final else [
        json.loads(p.read_text()) for p in sorted(CACHE.glob('titles*.json'))]
    return {r['id']:r for b in blocks for r in b['rows'] if included(r)}

def text(key):
    s=(CACHE/(key+'.txt')).read_text()
    return re.sub(r'\s','',s).replace('，',',').replace('．','.').replace('％','%')

def clean(a):
    return float(a.replace(',','').replace('万',''))*(10000 if a.endswith('万') else 1)

def check(t,notice):
    nums=r'(?<![\d.,])([\d][\d,]*(?:\.\d+)?万?)'
    nums=nums.replace('.,','.')
    times=[]
    for m in re.finditer(r'(20\d\d)年(\d{1,2})月(\d{1,2})日',t):
        d=date(*map(int,m.groups()))
        if 0<=(date.fromisoformat(notice)-d).days<=12:times.append((m.start(),str(d)))
    def prices(s):
        return [(m.start(),float(m[1])) for m in re.finditer('最'+s+r'[^0-9。]{0,14}(\d+(?:\.\d+)?)元',t)]
    def values(s):
        out=[]
        for m in re.finditer(nums+s,t):
            try:v=clean(m[1])
            except ValueError:continue
            if v>0:out.append((m.start(),v))
        return out
    pairs=set()
    for i,h in prices('高'):
        for j,l in prices('低'):
            if abs(i-j)>115 or h<l or l<=0:continue
            for k,q in values('股'):
                if not i-230<=k<=i+120 or not q.is_integer():continue
                for m,a in values('元'):
                    if not i-130<=m<=i+180 or not l*.995<=a/q<=h*1.005:continue
                    when=[d for pos,d in times if min(i,j,k)-350<=pos<min(i,j,k)]
                    if when:pairs.add((when[-1],int(q),round(a,2),l,h))
    return pairs

def inspect(r):
    key=r['id']
    if not (CACHE/(key+'.txt')).exists():return dict(status='missing')
    src=hashlib.sha256((CACHE/(key+'.pdf')).read_bytes()).hexdigest()
    pairs=check(text(key),r['date'])
    if len(pairs)==1:
        return dict(status='parsed',sha=src,trade=list(pairs)[0])
    return dict(status='manual',sha=src)

def run(final=True):
    out=[]
    for key,r in sorted(records(final).items()):
        if not chosen(key):continue
        z=inspect(r)
        out.append({**r,**z})
    return out
if __name__=='__main__':
    from collections import Counter
    v=run((HERE/'titles.json.gz').exists())
    print(Counter(r['status'] for r in v))
    print([r['id'] for r in v if r['status']=='manual'][:50])
