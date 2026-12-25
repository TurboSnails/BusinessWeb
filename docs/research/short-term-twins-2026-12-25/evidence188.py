"""Post-result public NAV and announcement checks for Japan and S&P 500. No NAV in the signal."""
from fetch188 import TMP,HERE,gzip,json,time,hashlib,subprocess
from datetime import datetime,timezone,timedelta
import re
def get(url,name):
    p=TMP/name
    if not p.exists():
        time.sleep(.85)
        b=subprocess.check_output(['curl','-fsSL','--compressed','--retry','2','--max-time','20','-A','Mozilla/5.0','-e','https://fundf10.eastmoney.com/',url])
        assert len(b)>300
        p.write_bytes(b)
    b=p.read_bytes()
    return b.decode(),dict(url=url,sha256=hashlib.sha256(b).hexdigest())
def run():
    TMP.mkdir(exist_ok=True)
    out={}
    for code in ['513520','513000','159612','513500']:
        text,info=get(f'https://fund.eastmoney.com/pingzhongdata/{code}.js',code+'-nav')
        z=json.loads(re.search(r'Data_netWorthTrend\s*=\s*(\[.*?\]);',text).group(1))
        day=lambda t:datetime.fromtimestamp(t/1000,timezone(timedelta(hours=8))).date().isoformat()
        nav={day(x['x']):x['y'] for x in z if day(x['x'])<='2026-11-27' and x['y']}
        out[code]=dict(nav=nav,sources=[info],notices=[])
        print(code,len(nav),flush=True)
    for code in out:
        page=1
        while True:
            url=f'https://api.fund.eastmoney.com/f10/JJGG?fundcode={code}&pageIndex={page}&pageSize=100&type=0'
            text,info=get(url,f'{code}-note{page}')
            z=json.loads(text)
            a=z['Data']
            assert a and all(x['FUNDCODE']==code for x in a)
            out[code]['sources'].append(info)
            out[code]['notices']+=[[x['PUBLISHDATEDesc'],x['TITLE'],x['ID']] for x in a
                    if x['PUBLISHDATEDesc']<='2026-11-27' and re.search('溢价|停牌|复牌',x['TITLE'])]
            print(code,page,z['TotalCount'],flush=True)
            if page*100>=z['TotalCount'] or min(x['PUBLISHDATEDesc'] for x in a)<'2019-01-01':break
            page+=1
    (HERE/'evidence.json.gz').write_bytes(gzip.compress(json.dumps(out,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':run()
