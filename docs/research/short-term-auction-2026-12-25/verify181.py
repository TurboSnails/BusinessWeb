"""Spot-check Treasury notices when whole-year tenor differs from original issue."""
from fetch181 import *
import re
import io
import subprocess
from pypdf import PdfReader

def evidence(r):
    k=r['auction_date']
    name=r['pdf_filenm_announcemt']
    src=f'https://www.treasurydirect.gov/instit/annceresult/press/preanre/{k[:4]}/'+name
    raw=subprocess.check_output(['curl','-fsSL','--max-time','20','--retry','1',src])
    data=dict(url=src,sha256=hashlib.sha256(raw).hexdigest())
    pdf=PdfReader(io.BytesIO(raw))
    text=' '.join(pdf.pages[0].extract_text().replace('\u2010','-').split())
    compact=re.sub('[^a-zA-Z0-9]','',text).lower()
    event=datetime.strptime(k,'%Y-%m-%d')
    d=event.strftime('%B')+str(event.day)+str(event.year)
    d0=event.strftime('%B%d%Y')
    match=re.search(r'9128[A-Z0-9]{5}',text)
    term=r['security_term'].replace('-','').lower()
    return dict(data,day=k,term=r['security_term'],original=r['original_security_term'],cusip=r['cusip'],
                announced=match[0] if match else None,term_found=term in compact,
                date_found=d.lower() in compact or d0.lower() in compact)

if __name__=='__main__':
    out=[]
    for r in read('auctions')['rows']:
        if not ('2002-08'<=r['auction_date']<'2026-10' and r['floating_rate']==r['inflation_index_security']=='No'
                and 'Month' not in r['security_term'] and r['security_term']!=r['original_security_term']):continue
        try:
            a=evidence(r)
            print(r['auction_date'],a['term_found'],a['date_found'],a['announced'],a['cusip'],flush=True)
            out.append(a)
        except Exception as e:
            print(r['auction_date'],e,flush=True)
        time.sleep(.3)
    (ROOT/'notice_verified.json').write_text(json.dumps(out,indent=2)+'\n')
