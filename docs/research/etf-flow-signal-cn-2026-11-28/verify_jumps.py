"""L-059 REVIEW-1 必改 9：上交所宽基 2012-01 至 2023-10「份额单日变化超过 1.5 倍、未判为折算」且 |flow| ≥ 上交所宽基规模 0.5%
（或当日无自有价格）的日子，对照基金公告核实。

公告来源：东方财富基金公告列表 api.fund.eastmoney.com/f10/JJGG（巨潮资讯 fund 栏目不收录这些上交所 ETF，2026-11-28 试过返回 0 条）。
判定（写死）：该基金在 [d − 15, d + 15] 自然日内有标题含「折算|拆分|合并|份额变更」的公告 → 「有折算类公告，需人工判读」；
没有 → 「无折算类公告：按真实申赎处理」（公告不披露单日申赎额，单日金额本身无法由公告核实）。
用法：python3 -I verify_jumps.py <repo root> <checklist.json> <out.json>
"""
import sys, os, json, time, re, urllib.request, datetime as D, hashlib

ROOT, CHK, OUT = sys.argv[1:4]
RAW = os.path.join(ROOT, 'data-raw/etf-flow-signal-cn/raw/announcements')
os.makedirs(RAW, exist_ok=True)
items = json.load(open(CHK))['check_list']
PAT = re.compile(r'折算|拆分|合并|份额变更')

def fetch_all(code):
    rows, pg, man = [], 1, []
    while True:
        f = os.path.join(RAW, f'em-jjgg-{code}-p{pg}.json')
        url = f'https://api.fund.eastmoney.com/f10/JJGG?fundcode={code}&pageIndex={pg}&pageSize=100&type=0'
        if not os.path.exists(f):
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Referer': 'https://fundf10.eastmoney.com/'})
            b = urllib.request.urlopen(req, timeout=30).read()
            open(f, 'wb').write(b); time.sleep(2)
        b = open(f, 'rb').read()
        man.append({'file': os.path.basename(f), 'url': url, 'sha256': hashlib.sha256(b).hexdigest()})
        d = json.loads(b).get('Data') or []
        rows += d
        if len(d) < 100:
            return rows, man
        pg += 1

cache, manifest, out = {}, [], []
for it in items:
    c = it['code']
    if c not in cache:
        cache[c], m = fetch_all(c); manifest += m
    d0 = D.date.fromisoformat(it['date'])
    near = [{'date': a['PUBLISHDATEDesc'], 'title': a['TITLE'], 'id': a.get('ID')} for a in cache[c]
            if a.get('PUBLISHDATEDesc') and abs((D.date.fromisoformat(a['PUBLISHDATEDesc'][:10]) - d0).days) <= 15 and PAT.search(a.get('TITLE') or '')]
    it = dict(it)
    it['n_announcements_total'] = len(cache[c])
    it['split_like_announcements_pm15d'] = near
    it['verdict'] = '有折算类公告，需人工判读' if near else '无折算类公告：按真实申赎处理'
    out.append(it)
json.dump({'items': out, 'manifest': manifest}, open(OUT, 'w'), ensure_ascii=False, indent=1)
for it in out:
    print(it['date'], it['code'], it['name'], it['share_ratio'], 'own', it['own_price_t'], 'flow', it['flow_yi'], 'share', it['share_of_sh_broad_aum'], '|', it['verdict'], [n['title'][:30] for n in it['split_like_announcements_pm15d']])
