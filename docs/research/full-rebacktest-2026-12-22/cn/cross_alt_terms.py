"""质询 alt 第 1 项：到期赎回价 / 触发比例 / 期限的独立解析，和前推脚本原函数逐只比。
清单 = 东财 RPT_BOND_CB_LIST 2026-12-22 抓取，只取条款与日期字段，没有价格。用法：python -I cross_alt_terms.py <list.json>"""
import json, os, re, subprocess, sys
H = os.path.dirname(os.path.abspath(__file__)); inp = sys.argv[1]; L = json.load(open(inp)); tmp = '/private/tmp/bwrb/cn/xalt/js_terms.json'
subprocess.run(['node', H + '/cross_alt_terms.mjs', inp, tmp], check=True); JS = {x['code']: x for x in json.load(open(tmp))}
TODAY = '2026-12-22'; day = lambda s: (s or '')[:10]
def mine(x):
    """只看「有条件赎回」之前的到期条款；没有这个标题就截到「转股期」或 30 个交易日触发条件之前。取其中所有 100–140 的百分数或元数。"""
    t = (x['REDEEM_CLAUSE'] or '').translate(str.maketrans('（），％：', '(),%:')); t = re.sub(r'\s', '', t)
    i = [m.start() for m in re.finditer(r'有条件赎回|转股期内|连续三十|连续30', t)]; head = t[:min(i)] if i else t
    # 有的条款把到期赎回写在有条件赎回之后
    j = t.find('到期赎回', len(head)); tail = t[j:j + 200] if j > 0 else ''
    def nums(s): return [(float(a or b), s[max(0, m.start() - 14):m.end() + 16]) for m in re.finditer(r'(1\d\d(?:\.\d+)?)%|(1\d\d(?:\.\d+)?)元', s) for a, b in [m.groups()] if 100 <= float(a or b) <= 140]
    def up(s): return [(100 + float(m.group(1)), s[max(0, m.start() - 14):m.end() + 16]) for m in re.finditer(r'上浮(\d{1,2}(?:\.\d+)?)%', s)]   # 「上浮 8%」= 108；「上浮 115%」按 115 读
    f = lambda s: nums(s) or up(s); c = f(head) or f(tail); src = head if f(head) else tail
    rates = [float(a) for a in re.findall(r'(\d+(?:\.\d+)?)%', (x['INTEREST_RATE_EXPLAIN'] or '').replace('％', '%').replace(' ', ''))]
    ex = bool(re.search(r'不含(?:最后一?[期年]|当期|当年|利息)', src)); R = None if not c else c[0][0] + (rates[-1] if ex and rates else 0)
    k = re.findall(r'转股价格?的?(?:的)?(1\d\d(?:\.\d+)?)%', t); return dict(R=R, n=len({a for a, _ in c}), ctx=c[0][1] if c else head[:90], K=float(k[0]) if k else None, rates=rates)
pend = [x for x in L if not x['SECURITY_CODE'].startswith('404') and (not x['LISTING_DATE'] or day(x['LISTING_DATE']) > TODAY) and day(x['VALUE_DATE']) >= '2026-06-01']
live = [x for x in L if not x['SECURITY_CODE'].startswith('404') and x['LISTING_DATE'] and day(x['LISTING_DATE']) <= TODAY and (not x['DELIST_DATE'] or day(x['DELIST_DATE']) > TODAY)]
allb = [x for x in L if not x['SECURITY_CODE'].startswith('404')]
def scan(rows, title):
    bad = []; unk = []; amb = []
    for x in rows:
        c = x['SECURITY_CODE']; m, j = mine(x), JS[c]; last = m['rates'][-1] if m['rates'] else 0; R = m['R'] if m['R'] is not None else 100 + last
        rec = dict(代码=c, 名称=x['SECURITY_NAME_ABBR'], 脚本=j['R'], 脚本读到=j['Rparsed'], 我=R, 我读到=m['R'] is not None, 原文=m['ctx'], 触发_脚本=j['K'], 触发_我=m['K'], 起息=day(x['VALUE_DATE']))
        if abs(R - j['R']) > 1e-9: bad.append(rec)
        if m['R'] is None: unk.append(rec)
        if m['n'] > 1: amb.append(rec)
        if m['K'] and m['K'] != j['K'] or m['rates'] != j['rates']: rec['其他不同'] = True; bad.append(rec) if rec not in bad else None
    print(f'\n== {title}：{len(rows)} 只；到期价不同或触发 / 利率不同 {len(bad)}；我也读不到 {len(unk)}；多个候选数 {len(amb)}')
    for b in bad: print('  不同', b)
    for b in unk[:12]: print('  读不到', b)
    for b in amb[:8]: print('  多值', b)
    return dict(只数=len(rows), 不同=bad, 我也读不到=unk, 多值=amb)
R = {'在交易': scan(live, '在交易'), '已发行未上市': scan(pend, '已发行未上市'), '2018 年起存在过的全部': scan([x for x in allb if day(x['VALUE_DATE']) >= '2012-01-01' and (not x['DELIST_DATE'] or day(x['DELIST_DATE']) >= '2018-01-01')], '2018 年起存在过的全部')}
json.dump(R, open(H + '/cross-alt-terms.json', 'w'), ensure_ascii=False, indent=1)
