"""补取「换成同期可选的其他宽基」检查用的 ETF：不复权日线 + 分红拆分事件。
只用公开免费接口，串行，每次间隔 1.3 秒；行情截到 2026-11-27。输出 inputs-extra-etf.json.gz。"""
import gzip, json, os, re, time, urllib.request, sys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'inputs-extra-etf.json.gz')
RAW = '/private/tmp/bwrb/cn/raw'
CODES = {'510050': 1, '159919': 0, '510180': 1, '159902': 0, '159922': 0, '512500': 1, '159949': 0,
         '510330': 1, '159845': 0, '588000': 1, '513100': 1, '518880': 1, '511010': 1}
UA = {'User-Agent': 'Mozilla/5.0', 'Referer': 'https://quote.eastmoney.com/'}
def get(url, name, enc='utf-8'):
    p = f'{RAW}/{name}'
    if os.path.exists(p): return open(p, encoding='utf-8').read()
    for k in range(4):
        time.sleep(1.3 * (k + 1))
        try:
            s = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=25).read().decode(enc, 'replace')
            if len(s) > 200:
                open(p, 'w', encoding='utf-8').write(s); return s
        except Exception as e: print(name, k, repr(e)[:120], flush=True)
    return None
out = {'note': __doc__, 'kline': {}, 'events_html': {}, 'missing': []}
for c, m in CODES.items():
    s = get(f'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={m}.{c}&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f57&klt=101&fqt=0&beg=20040101&end=20261127&lmt=10000', f'k_{c}.json')
    ks = json.loads(s)['data']['klines'] if s and json.loads(s).get('data') else None
    h = get(f'https://fundf10.eastmoney.com/fhsp_{c}.html', f'f_{c}.html')
    if not ks or not h: out['missing'].append(c); print('MISSING', c, bool(ks), bool(h)); continue
    out['kline'][c] = [[x.split(',')[0]] + [float(v) for v in x.split(',')[1:]] for x in ks]
    t = re.sub(r'<[^>]+>', ' ', h[h.find('分红送配详情'):]); t = re.sub(r'\s+', ' ', t)
    div = [[a, float(b) / 10] for a, b in re.findall(r'(\d{4}-\d\d-\d\d) 每10?份派现金([\d.]+)元', t)]
    per1 = [[a, float(b)] for a, b in re.findall(r'(\d{4}-\d\d-\d\d) 每份派现金([\d.]+)元', t)]
    if per1: div = per1
    spl = [[a, float(b)] for a, b in re.findall(r'(\d{4}-\d\d-\d\d) 份额(?:折算|分拆|拆分|合并) 1:([\d.]+)', t)]
    out['events_html'][c] = {'text': t[:1500], 'div': div, 'split': spl}
    print(c, out['kline'][c][0], out['kline'][c][-1], 'div', len(div), 'split', spl, flush=True)
gzip.open(OUT, 'wt', encoding='utf-8').write(json.dumps(out, ensure_ascii=False))
