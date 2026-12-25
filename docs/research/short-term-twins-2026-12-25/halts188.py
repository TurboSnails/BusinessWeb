"""Read temporary halt notices and record only short evidence tags, never trade on inferred times."""
from fetch188 import HERE,request,json,gzip,TMP
import re
def run():
    data=json.load(gzip.open(HERE/'evidence.json.gz'))
    out={}
    for c in ['159612','513000','513520','513500']:
        for day,title,aid in data[c]['notices']:
            if '停牌' not in title or '估值' in title:continue
            if c=='159612' and '临时' not in title and day not in ('2025-01-10','2025-01-24'):continue
            url='https://np-cnotice-fund.eastmoney.com/api/content/ann?client_source=web_fund&show_all=1&art_code='+aid
            z,meta=request(url,aid)
            s=re.sub(r'\s+','',z['data']['notice_content'])
            assert day not in ['','None']
            tag='to_close' if re.search('(?:停牌|停盘|暂停交易)至(?:当日)?收市',s) else 'check'
            if '10:30' in s or '10：30' in s or '10时30' in s:tag='morning' if tag=='check' else tag
            if day=='2025-01-10' and c=='159612' and '复牌时间另行公告' in s:tag='until_notice'
            if '即时起至该日收市停牌' in s or '即时起至收市暂停' in s:tag='to_close'
            if not s:tag='no_text'
            print(c,day,aid,tag,re.findall('.{0,16}(?:停牌|停盘).{0,18}',s)[:3],flush=True)
            if aid=='AN202402281623986448':
                # Manually verified, Shanghai exchange notice page 1.
                meta['pdf']='https://www.sse.com.cn/disclosure/fund/announcement/c/new/2024-02-29/513520_20240229_P60I.pdf'
                tag='morning'
            out[aid]=dict(day=day,code=c,tag=tag,**meta)
    (HERE/'halts.json').write_text(json.dumps(out,indent=2)+'\n')
if __name__=='__main__':run()
