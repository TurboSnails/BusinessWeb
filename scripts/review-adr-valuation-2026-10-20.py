"""Render the 2026-10-20 valuation draft and rating tiers for the 66 ADR companies (美股非标普; SOFI keeps src/data/details/sofi.ts).

Inputs  public/research/adr-2026-10-07/{previous,patches,models,input}.json, focus.tsv   (2026-10-07 fact review)
        src/data/companyMarketSnapshot.json                                           (per-company price/date; SNAPSHOT_PATH override)
        public/research/data-refresh-2026-10-20/yahoo-quote-batch.json                (vendor EPS / dividend, the snapshot's valuationSource)
        public/data/dcf-prefill.json                                                  (original FYH annotations frozen below; live file not read)
Outputs src/data/details/adrValuation.ts (rt/h/s/ratio/x/z/i overlay), public/research/adr-valuation-2026-10-20/{valuation.json,summary.csv,README.md}
No network, no clock: re-running produces identical files.
Rating ladder is copied from scripts/review-cn-itucd-2026-10-07.py (lines 214-236). Valuation is an uncertified research hypothesis.
"""
import csv
import io
import json
from collections import Counter
from pathlib import Path
from datetime import date, datetime, timezone
import os

ROOT = Path(__file__).resolve().parents[1]
VERSION = '2026-10-20'
EARNINGS_FROZEN_AT = '2026-10-20'
# 每家口径行统一带的说明（2026-10-20 差距分析建议 1）：不改任何评级与情景价，只讲清三件事
FRAMING = ('情景价=冻结盈利×所选倍数的条件情景，期限未定义，不是今日 DCF 价值，也不是 12 个月目标价；'
           '悲观价不是最低价，不代表最大损失；'
           '评级每个工作日随价格按规则重算，价格贴近悲观价时盈亏比会跳变，评级变化不等于基本面变化。')
FROZEN_VENDOR = f'research/data-refresh-{EARNINGS_FROZEN_AT}/yahoo-quote-batch.json'
SNAPSHOT_PATH = Path(os.environ.get('SNAPSHOT_PATH', ROOT / 'src/data/companyMarketSnapshot.json'))
SRC = ROOT / 'public/research/adr-2026-10-07'
OUT = Path(os.environ.get('OUT_DIR', ROOT / f'public/research/adr-valuation-{VERSION}'))
TS = OUT / 'adrValuation.ts' if os.environ.get('OUT_DIR') else ROOT / 'src/data/details/adrValuation.ts'
DISCLAIMER = '估值初稿（未认证），仅为研究假设，不构成买卖建议。'
YAHOO_FILE = FROZEN_VENDOR
OUT.mkdir(parents=True, exist_ok=True)

previous = json.loads((SRC / 'previous.json').read_text())['companies']
patches = {p['code']: p for p in json.loads((SRC / 'patches.json').read_text())}
models = json.loads((SRC / 'models.json').read_text())
fx = json.loads((SRC / 'input.json').read_text())['fx']
audit = {r['code']: r for r in json.loads((SRC / 'audit.json').read_text())['companies']}
focus = {}
for line in (SRC / 'focus.tsv').read_text().splitlines():
    if line.strip():
        c, biz, driver, risk, watch, method, segs = line.split('|')
        focus[c] = dict(biz=biz, driver=driver, risk=risk, watch=watch)
snap = json.loads(SNAPSHOT_PATH.read_text())

def input_note(price_date, fallback=False):
    days = (date.fromisoformat(price_date[:10]) - date.fromisoformat(EARNINGS_FROZEN_AT)).days
    note = f'盈利输入冻结于 {EARNINGS_FROZEN_AT}'
    if days < 0 or days > 14:
        note += f'；价格日期与盈利输入冻结日相差 {abs(days)} 天（价格日期{ "早于" if days < 0 else "晚于" }冻结日）'
    if fallback:
        note += '；快照缺失，使用冻结供应商/模型旧报价回退'
    return note + '。' + FRAMING


def price_range(records):
    dates = sorted({r['priceDate'][:10] for r in records})
    return dates[0] if dates[0] == dates[-1] else dates[0] + '～' + dates[-1]

yq = {q['symbol']: q for q in json.loads((ROOT / 'public' / YAHOO_FILE).read_text())['quotes'].values()}
# Cross-vendor validation compares simultaneous frozen quotes, not different trading days.
frozen_tencent = json.loads((ROOT / f'public/research/data-refresh-{EARNINGS_FROZEN_AT}/tencent-quotes.json').read_text())['quotes']
# FYH annotations frozen with this overlay version (original published x lines).
# The live dcf-prefill.json is refreshed separately and must not drift on a price-only run.
prefill = {code: dict(fyh=dict(now=now, pct=pct, med=med, n=n))
           for code, now, pct, med, n in [
               ('ASML', 1.92, 34, 2.43, 55), ('SHOP', 0.7, 77, 0.34, 55),
               ('ARM', -0.03, 41, -0.03, 38), ('MELI', 11.55, 92, 4.45, 55)]}

# class: (中文名, bear PE, base PE, bull PE, 倍数依据, bear growth offset)；结构与 cn-itucd CLS 相同，倍数为全球同业常见区间的研究假设
CLS = {
    'foundry': ('晶圆代工', 16, 22, 28, '代工资本密集、盈利取决于稼动率与折旧，取全球代工龙头常见 PE 区间', 35),
    'semieq': ('半导体设备', 22, 30, 38, '设备订单随晶圆厂资本开支波动，龙头享技术垄断溢价但不外推高景气', 35),
    'chipip': ('芯片 IP / 授权', 35, 50, 65, '授权与版税模式毛利高、增速依赖新架构渗透，倍数对增速极敏感', 35),
    'mem': ('存储', 7, 11, 15, '存储盈利随 DRAM/NAND 价格周期大幅波动，沿用 cn-itucd 存储类倍数', 40),
    'pharma': ('大型制药', 11, 15, 19, '专利悬崖与管线兑现决定盈利，取全球大型药企常见 PE 区间', 25),
    'biotech': ('创新药 / 生物科技', 25, 35, 45, '刚转盈利的创新药企估值依赖新药放量，倍数高且波动大', 35),
    'software': ('企业软件', 20, 27, 34, '订阅与云积压提供可见度，取成熟企业软件常见 PE 区间', 25),
    'netgrowth': ('全球互联网 / 平台成长', 22, 32, 42, '平台成长股盈利基数低、增速高，倍数按成长平台常见区间', 35),
    'cninternet': ('中概互联网', 9, 13, 17, '中概股含监管、竞争与地缘折价，倍数低于美国同业', 30),
    'cnconsumer': ('中概消费 / 服务', 11, 15, 19, '餐饮、零售与酒店盈利取决于同店与扩店，含中概折价', 25),
    'cnlogistics': ('快递物流', 9, 12, 15, '快递价格战与件量增速决定盈利，资本开支较高', 25),
    'cnedu': ('教育服务', 12, 17, 22, '教培盈利取决于报名人数与监管边界，现金预收较多', 30),
    'propsvc': ('房产交易服务', 10, 14, 18, '佣金收入随房地产成交量波动，按地产链周期处理', 35),
    'auto': ('汽车整车', 6, 8, 11, '整车盈利受销量、价格战、关税与汇率影响；cn-itucd 未把汽车列入周期封顶集合，本轮一致不封顶但倍数取低位', 30),
    'media': ('消费电子 / 娱乐', 14, 18, 23, '游戏、音乐、影视与传感器多分部，取综合娱乐公司常见区间', 25),
    'oilmaj': ('石油天然气', 7, 10, 13, '油气盈利随油价与炼化价差波动，按资源周期处理', 30),
    'mining': ('矿业', 7, 10, 13, '铁矿、铜等商品价格决定盈利，按资源周期处理', 35),
    'rail': ('铁路运输', 15, 19, 23, '铁路特许网络现金流稳定、运量随工业周期温和波动', 20),
    'staples': ('必选消费', 15, 19, 23, '品牌消费品盈利稳定、增长慢，取全球必选消费常见区间', 20),
    'tobacco': ('烟草', 8, 10, 12, '烟草现金流稳定但量下滑、监管风险高，倍数低', 15),
    'itsvc': ('IT 服务外包', 16, 21, 26, 'IT 外包盈利取决于大客户预算与人员利用率，增长温和', 20),
    'fintech': ('支付 / 金融科技', 5, 8, 11, '巴西支付机构盈利受利率与信用成本影响，含当地高利率折价', 30),
}
CYCLICAL = {'foundry', 'mem', 'oilmaj', 'mining', 'propsvc'}  # cn-itucd CYCLICAL 中出现的 foundry/mem/oilmaj + 资源（矿业）、地产链
# 金融股（银行 / 券商）：股息率法。(中文名, bear 股息率, base, bull, bear DPS 系数, bull DPS 系数)
DIV = ('银行 / 券商', 7.0, 5.0, 4.0, 0.8, 1.05)
DIV_MIN, DIV_MAX = 3.0, 8.0

CLASS = {
    'TSM': 'foundry', 'ASML': 'semieq', 'ARM': 'chipip', 'SKHY': 'mem',
    'NVO': 'pharma', 'AZN': 'pharma', 'NVS': 'pharma', 'SNY': 'pharma', 'GSK': 'pharma', 'ONC': 'biotech',
    'SAP': 'software', 'SHOP': 'netgrowth', 'SPOT': 'netgrowth', 'MELI': 'netgrowth', 'SE': 'netgrowth', 'GRAB': 'netgrowth', 'CPNG': 'netgrowth',
    'SPCX': 'netgrowth',
    'BABA': 'cninternet', 'PDD': 'cninternet', 'JD': 'cninternet', 'BIDU': 'cninternet', 'NTES': 'cninternet', 'TCOM': 'cninternet',
    'TME': 'cninternet', 'VIPS': 'cninternet', 'BILI': 'cninternet',
    'YUMC': 'cnconsumer', 'MNSO': 'cnconsumer', 'HTHT': 'cnconsumer', 'ZTO': 'cnlogistics', 'TAL': 'cnedu', 'EDU': 'cnedu', 'BEKE': 'propsvc',
    'TM': 'auto', 'HMC': 'auto', 'NIO': 'auto', 'XPEV': 'auto', 'LI': 'auto', 'SONY': 'media',
    'SHEL': 'oilmaj', 'TTE': 'oilmaj', 'BP': 'oilmaj', 'E': 'oilmaj', 'PBR': 'oilmaj', 'VALE': 'mining', 'BHP': 'mining', 'RIO': 'mining',
    'CNI': 'rail', 'UL': 'staples', 'DEO': 'staples', 'BTI': 'tobacco', 'INFY': 'itsvc', 'STNE': 'fintech', 'PAGS': 'fintech',
    'HSBC': 'div', 'MUFG': 'div', 'SMFG': 'div', 'TD': 'div', 'RY': 'div', 'LYG': 'div', 'HDB': 'div', 'IBN': 'div', 'ITUB': 'div', 'NU': 'div',
    'FUTU': 'div',
}
codes = [c['code'] for c in previous]
assert len(codes) == 66 and 'SOFI' not in codes and set(codes) == set(CLASS), set(codes) ^ set(CLASS)


def usd(v):
    return f'US${v:,.2f}'


def chg(v, P):
    return f'{(v / P - 1) * 100:+.0f}%'


def fx_note(fc):
    if fc == 'USD':
        return '财报币种 USD，与交易币种一致，无需换算'
    r = fx.get(f'{fc}USD=X')
    rate = f'input.json fx {fc}USD=X {r["regularMarketPrice"]:.6g}（2026-10-07 Yahoo 快照）' if r else f'input.json fx 未收录 {fc}USD [MISSING]'
    return f'财报币种 {fc}、交易币种 USD：供应商 EPS/股息已是每 ADS 美元口径，本轮不再二次换算以免重复折算；参考汇率 {rate}'


def rate_ladder(valued, flags, ratio, cls):
    """Verbatim port of scripts/review-cn-itucd-2026-10-07.py 214-236 (ocf<0 cap has no input here, see x line)."""
    if not valued:
        return '回避', None
    if flags or ratio is None:
        rating = '观察'
    elif ratio >= 2:
        rating = '优先关注'
    elif ratio >= 1:
        rating = '条件关注'
    else:
        rating = '观察'
    capped = None
    if rating == '优先关注':
        rating, capped = '条件关注', ('ratio>8' if ratio > 8 else 'single-method')
    if rating == '条件关注' and ratio is not None and ratio > 8:
        rating, capped = '观察', 'ratio>8'
    if cls in CYCLICAL and rating in ('优先关注', '条件关注'):
        rating, capped = '观察', 'cyclical'
    return rating, capped


CAP_TEXT = {
    'single-method': '估值只有一套供应商盈利 × 类别倍数方法，未经第二种独立方法交叉验证，ratio ≥2 封顶条件关注',
    'ratio>8': '悲观价贴近现价使赔率畸高（>8:1），压力情景不足，封顶观察',
    'cyclical': '周期行业：需用中周期盈利估值，TTM / 前瞻低 PE 不自动代表便宜；未取得中周期盈利，评级封顶观察',
}

# 2026-12-06 专题笔记修正（docs/research/autonomous-driving-2026-12-06.md 第 4、7 节）：供应商 TTM EPS 为负、
# 规则会判回避的公司，笔记已按营收倍数给出三情景时改用笔记情景，评级按同一阶梯从情景重算（不再按亏损机械回避）。
ADR_NOTE_OVERRIDES = {
    'XPEV': {
        'note': 'docs/research/autonomous-driving-2026-12-06.md',
        'scenarios': (5.5, 9.9, 18.0),
        'assumption': '2027E 营收 1,000–1,150 亿元（专题笔记假设）；Q3 营收 242.8 亿元（+19%）、车辆毛利率 13.1%、现金 454 亿元，Q4 指引交付 16.9–17.4 万辆，10-26 获广州 L4 示范运营资格；仍亏损，PE 不适用',
        'multiples': ('0.35× P/S（国内整车 P/S 区间下沿）', '0.6× P/S', '1.0× P/S'),
        'method': '专题笔记 2026-12-06 的 P/S 法（0.35/0.6/1.0×，参照国内整车 P/S 区间）；亏损公司不用 PE',
        'why': '专题笔记（2026-12-06）按 P/S 重建情景，规则从情景重算为观察，研究门槛 ≤US$7.0',
    },
    # 2026-12-06 生物医药出海笔记（docs/research/china-biotech-global-2026-12-06.md 第 4 节）：旧 PE 情景的供应商 EPS
    # 冻结于 2026-10-20、未含 Q3，改用笔记每 ADS 情景价。笔记评级「高质量不追价」不在规则阶梯内，用 rating/ratingReason
    # 覆盖，规则结果写进结论与口径行（与 review-hk-valuation-2026-10-20.py NOTE_OVERRIDES['06160'] 同一口径）。
    'ONC': {
        'note': 'docs/research/china-biotech-global-2026-12-06.md',
        'scenarios': (209.0, 384.0, 570.0),
        'assumption': '2027E 营收约 83 亿美元（+20%）、GAAP 营业利润率约 20%、税后净利约 15 亿美元、ADS 约 118 百万（专题笔记假设）；Q3 总营收 18.90 亿美元、GAAP 净利 3.847 亿美元（约 $3.28/ADS）、FY2026 营收指引 69–70 亿美元（SEC 8-K 附件 99.1，2026-11-05）',
        'multiples': ('2027E EPS $9.5 × 22 倍', '2027E EPS $12.8 × 30 倍（PEG 约 1.5）', '2027E EPS $15 × 38 倍'),
        'method': '专题笔记 2026-12-06 的 2027E EPS × PE 法（$9.5 / $12.8 / $15 × 22 / 30 / 38 倍）；替换冻结于 2026-10-20、未含 Q3 的供应商 EPS 情景',
        'methodLabel': 'PE 法（专题笔记 2027E EPS）',
        'zone': '专题笔记 2:1 研究门槛 ONC ≤US$267（约 HK$161 / H 股、¥154 / A 股；A 股较 H 股溢价约 34%，不买 A 股）',
        'why': '专题笔记（2026-12-06）用 2027E EPS × PE 重建情景，现价高于 Base，2:1 研究门槛 ≤US$267（约 HK$161 / H 股）',
        'rating': '高质量不追价',
        'ratingReason': '专题笔记评级（2026-12-06）：高质量不追价，现价高于 Base，等到 ≤US$267 才考虑',
    },
}

records, blocks = [], []
for code in codes:
    q = yq[code]
    s = snap.get(f'adr:{code}')
    fallback = not s
    if fallback:
        s = dict(price=q['regularMarketPrice'], currency=q['currency'],
                 date=datetime.fromtimestamp(q['regularMarketTime'], timezone.utc).date().isoformat(),
                 provider='冻结 Yahoo 旧报价（快照缺失回退）', session='供应商旧报价')
    old = audit[code]['rating']
    judgment = audit[code]['judgment']
    fc = q.get('financialCurrency') or 'USD'
    fo = focus[code]
    cls = CLASS[code]
    P = s['price']
    assert s['currency'] == 'USD', code
    eps_t, eps_f = q.get('epsTrailingTwelveMonths'), q.get('epsForward')
    price_src = f'现价 {usd(P)}（companyMarketSnapshot adr:{code}，{s["date"]} {s["provider"]}，{s["session"]}）'
    eps_src = (f'盈利基数为 Yahoo 供应商 PE 反推（companyMarketSnapshot valuationSource={YAHOO_FILE}，{datetime.fromtimestamp(q["regularMarketTime"], timezone.utc).date().isoformat()}），非公司指引、非一手财报：'
               f'TTM EPS {usd(eps_t) if eps_t is not None else "[MISSING]"}/ADS（epsTrailingTwelveMonths，对应 trailingPE {q.get("trailingPE") or "[MISSING]"}），'
               f'前瞻 EPS {usd(eps_f) if eps_f is not None else "[MISSING]"}/ADS（epsForward 供应商共识，对应 forwardPE {q.get("forwardPE") or "[MISSING]"}）')
    flags, scen, ratio, model, zone = [], [], None, None, None
    loss = eps_t is None or eps_t <= 0
    method = 'div' if cls == 'div' else 'pe'
    names = ['悲观', '基准', '乐观']
    trig = [f'压力：{fo["risk"]}', f'验证：{fo["watch"]}', f'兑现：{fo["driver"]}']
    missing_reason = None

    ov = ADR_NOTE_OVERRIDES.get(code)
    if ov:
        valued = True
        cname = CLS[cls][0]
        values = list(ov['scenarios'])
        for i in range(3):
            scen.append(dict(name=names[i], prob='[MISSING]（未赋概率）', assumption=ov['assumption'] + f'；情景价取自 {ov["note"]}',
                             multiple=ov['multiples'][i], price=f'{usd(values[i])}（估值初稿）', change=chg(values[i], P), trigger=trig[i]))
        model = dict(method='note-ps', source=ov['note'], price=values)
        mult_note = ov['method']
    elif loss:
        valued = False
        cname = DIV[0] if method == 'div' else CLS[cls][0]
        missing_reason = f'TTM EPS 为负（供应商 epsTrailingTwelveMonths {eps_t}），不套 PE 情景、不给赔率' + ('' if old == '等待证据' else '；与 2026-10-07 原件复核「观察」口径冲突，待核读，不机械判回避')
    elif method == 'pe':
        cname, bearPE, basePE, bullPE, why, bear_off = CLS[cls]
        valued = eps_f is not None and eps_f > 0
        if not valued:
            missing_reason = '供应商前瞻 EPS 缺失或 ≤0'
        else:
            g = (eps_f / eps_t - 1) * 100  # vendor-implied growth replaces cn-itucd analyst g; base EPS = epsForward
            if not 0.5 <= eps_f / eps_t <= 3:
                flags.append(f'供应商前瞻 / TTM EPS 比值 {eps_f / eps_t:.2f} 超出 [0.5, 3]，口径或一次性项目待核')
            if q.get('trailingPE') and abs(q['regularMarketPrice'] / q.get('trailingPE') / eps_t - 1) > 0.02:
                flags.append('供应商 TTM PE 与 EPS 不自洽')
            frozen_price = frozen_tencent.get('us' + code, {}).get('price', q['regularMarketPrice'])
            if abs(frozen_price / q['regularMarketPrice'] - 1) > 0.03:
                flags.append('腾讯价与 Yahoo 价相差 >3%')
            eps = [eps_t * max(0.15, 1 + (g - bear_off) / 100), eps_t * (1 + g / 100), eps_t * (1 + (g + 20) / 100)]
            mult = [bearPE, basePE, bullPE]
            values = [e * m for e, m in zip(eps, mult)]
            bear, base, bull = values
            if not (bear < base < bull):
                base = max(base, bear * 1.05)
                bull = max(bull, base * 1.1)
                values = [bear, base, bull]
            gs = [g - bear_off, g, g + 20]
            for i in range(3):
                scen.append(dict(name=names[i], prob='[MISSING]（未赋概率）',
                                 assumption=f'TTM EPS {usd(eps_t)}/ADS（供应商）；前瞻盈利较 TTM {gs[i]:+.0f}%（基准 = 供应商共识 epsForward，悲观 −{bear_off} 个百分点、乐观 +20 个百分点，研究假设非公司指引）→ EPS {usd(eps[i])}',
                                 multiple=f'{mult[i]}× PE（{cname}类假设，单一倍数方法，未校准历史分位）',
                                 price=f'{usd(values[i])}（估值初稿）', change=chg(values[i], P), trigger=trig[i]))
            model = dict(method='pe', epsT=eps_t, epsF=eps_f, g=g, bearOff=bear_off, eps=eps, mult=mult, price=values)
            mult_note = f'{cname}类倍数 {bearPE}/{basePE}/{bullPE}× 为研究假设（{why}）'
    else:
        cname, ybear, ybase, ybull, kbear, kbull = DIV
        dps, dy = q.get('dividendRate'), q.get('dividendYield') or 0
        valued = True  # 盈利为正；股息率法能否成立见 missing_reason
        md = models[code]
        if md.get('numericDraft'):
            # 10-07 逐家核读的普通股 ROE-PB 草案（bvps / bvCurrency / ADS 比例 / 汇率已核对）：三档价直接取 models.json，已折算 USD 每 ADS / 每股
            ms = md['scenarios']
            values = [x['price'] for x in ms]
            assert [x['name'] for x in ms] == names and values[0] < values[1] < values[2], code
            assert abs(md['bear'] - values[0]) < 1e-9 and abs(md['base'] - values[1]) < 1e-9 and abs(md['bull'] - values[2]) < 1e-9, code
            for i, x in enumerate(ms):
                scen.append(dict(name=names[i], prob='[MISSING]（未赋概率）',
                                 assumption=f'ROE {x["roe"]}%、Ke {x["ke"]}%、g {x["g"]}%、权益折减 {x["equityHaircut"] * 100:.0f}%；BVPS {md["bvps"]} {md["bvCurrency"]}/股 × {md["ordinaryPerUsInstrument"]} 股/证券 × 汇率 {md["usdPerReportCurrency"]}（models.json 已核对）；静态 BV，未预测2027BV',
                                 # 标签显示折减后的有效倍数 = 价格 ÷ 每证券账面价值（models.json 的 pb 字段是折减前的，直接引用会与价格对不上）
                                 multiple=f'{values[i] / (md["bvps"] * md["ordinaryPerUsInstrument"] * md["usdPerReportCurrency"]):.2f}× PB（普通股 ROE-PB：(ROE−g)/(Ke−g)×(1−折减)；折减前 {x["pb"]:.2f}×；单一方法，未校准历史分位）',
                                 price=f'{usd(values[i])}（估值初稿）', change=chg(values[i], P), trigger=trig[i]))
            model = dict(method='roe-pb', source='models.json', bvps=md['bvps'], bvCurrency=md['bvCurrency'], ordinaryPerUsInstrument=md['ordinaryPerUsInstrument'],
                         usdPerReportCurrency=md['usdPerReportCurrency'], price=values)
            mult_note = '沿用 10-07 逐家核读的普通股 ROE-PB 草案（models.json）；方法单一、未预测 2027BV'
        elif not dps or dy < DIV_MIN:
            missing_reason = f'股息率法不适用：供应商股息率 {dy:.2f}% < {DIV_MIN:.0f}%，股息不是主要价值来源；PB–ROE 所需每 ADS 账面价值在供应商口径中币种 / ADS 比例错乱（priceToBook {q.get("priceToBook"):.2f}），不可核验'
        elif dy > DIV_MAX:
            missing_reason = f'供应商股息率 {dy:.2f}% > {DIV_MAX:.0f}%，可能含特别股息，未经公司公告核验，不硬算'
        elif abs(dps / q['regularMarketPrice'] * 100 / dy - 1) > 0.05:
            missing_reason = '供应商 dividendRate 与 dividendYield 不自洽，股息口径待核'
        else:
            dvals = [dps * kbear, dps, dps * kbull]
            ys = [ybear, ybase, ybull]
            values = [d / (y / 100) for d, y in zip(dvals, ys)]
            assumption = [f'股息较供应商前瞻年化股息 {usd(dps)}/ADS 下调 {(1 - kbear) * 100:.0f}% → {usd(dvals[0])}',
                          f'维持供应商前瞻年化股息 {usd(dps)}/ADS（dividendRate，现价股息率 {dy:.2f}%）',
                          f'股息上调 {(kbull - 1) * 100:.0f}% → {usd(dvals[2])}']
            for i in range(3):
                scen.append(dict(name=names[i], prob='[MISSING]（未赋概率）', assumption=assumption[i] + '；是否含特别股息未经公司公告核验',
                                 multiple=f'目标股息率 {ys[i]:.1f}%（{cname}股息率法假设，单一方法，未校准历史分位）',
                                 price=f'{usd(values[i])}（估值初稿）', change=chg(values[i], P), trigger=trig[i]))
            model = dict(method='div', dps=dps, dy=dy, dps3=dvals, yields=ys, price=values)
            mult_note = f'{cname}目标股息率 {ybear}/{ybase}/{ybull}% 为研究假设（成熟银行常见股息率区间；PB–ROE 因供应商账面价值口径错乱未采用）'

    if model is None:
        how = '持续盈利 PE 不适用' if loss else ('股息率法 / PB–ROE 输入不可核验' if method == 'div' else 'PE 输入不完整')
        for i, (a, t) in enumerate([(f'{missing_reason}；先核现金跑道、亏损来源与一次性项目' if loss else missing_reason, trig[0]),
                                    (f'先证明：{fo["watch"]}；至少连续两个季度盈利为正再重建情景' if loss else f'补齐一手财报的每 ADS 账面价值 / 股息政策后重建：{fo["watch"]}', trig[1]),
                                    (f'{fo["driver"]}兑现并转为可核实盈利与现金', trig[2])]):
            scen.append(dict(name=names[i], prob='[MISSING]（未赋概率）', assumption=a, multiple=how,
                             price='[MISSING]（未建立可核验价值）', change='[MISSING]', trigger=t))
        ratio_txt = f'[MISSING]：{missing_reason}'
        zone = '[MISSING]：未建立可核验价值，不给条件研究门槛。'
    else:
        bear, base, bull = model['price']
        if bear >= P:
            flags.append('悲观价 ≥ 现价，视为数据异常')
            ratio_txt = f'不可计算：悲观价 {usd(bear)} ≥ 现价 {usd(P)}，数据异常，评级封顶观察'
        elif P >= base:
            ratio_txt = f'不成立：现价 {usd(P)} ≥ 基准价 {usd(base)}'
        else:
            ratio = (base - P) / (P - bear)
            ratio_txt = f'(Base {base:.2f} − P {P:.2f}) ÷ (P {P:.2f} − Bear {bear:.2f}) = {ratio:.2f}:1'
        threshold = (base + 2 * bear) / 3
        model['threshold'] = threshold
        zone = f'条件研究门槛 P ≤ {usd(threshold)}，按 (Base+2×Bear)/3 反推；是研究假设，不是已认证买入区，悲观价不保证最大损失。'
        if ov and ov.get('zone'):
            zone = ov['zone'] + '；' + zone

    loss_rule = loss and not ov  # 笔记已重建情景的亏损公司按情景评级
    rating, capped = rate_ladder(valued and not loss_rule, flags, ratio, cls)
    if loss_rule and old != '等待证据':
        rating = '观察'  # 供应商 EPS 为负但 10-07 原件复核为观察：不机械判回避，待核读
    rule_rating = rating
    if ov and ov.get('rating') and ov['rating'] != rating:
        rating = ov['rating']  # 笔记评级覆盖规则结果；规则结果写进结论与口径行
    cap_reasons = []
    if loss_rule and old != '等待证据':
        cap_reasons.append('loss-vendor-conflict')
    elif loss_rule:
        cap_reasons.append('loss')
    elif model is None:
        cap_reasons.append('missing-value')
    else:
        # Count each flag category once per company, even when both are present.
        flag_reasons = {'bear>=price' if '悲观价' in f else 'data-flag' for f in flags}
        cap_reasons.extend(reason for reason in ('bear>=price', 'data-flag') if reason in flag_reasons)
        if capped:
            cap_reasons.append(capped)
        if cls in CYCLICAL and not capped:
            cap_reasons.append('cyclical(no-effect)')
    ratio_line = f'现价 {usd(P)}；{ratio_txt}；未四舍五入计算；盈利 / 股息与倍数均为研究假设，不认证可交易赔率。'
    base_txt = f'基准 {scen[1]["price"].replace("（估值初稿）", "")}（{scen[1]["change"]}）' if model else '情景价 [MISSING]'
    why_rt = {'loss': 'TTM 亏损按规则回避（10-07 原件复核亦为等待证据）', 'loss-vendor-conflict': '供应商 EPS 为负但 10-07 原件复核为观察，口径冲突待核读，保留观察', 'missing-value': '未建立可核验价值，ratio 缺失'}.get(cap_reasons[0] if cap_reasons else '', '')
    if ov:
        why_rt = ov['why']
        if rating != rule_rating:
            why_rt = f"{ov['ratingReason']}；价格规则结果为{rule_rating}（{ov['why']}）"
    if not why_rt:
        why_rt = CAP_TEXT[capped] if capped else ('数据不稳定标记' if flags else (f'赔率 {ratio:.2f}:1' if ratio is not None else ratio_txt))
    method_txt = ov.get('methodLabel', 'P/S 法') if ov else (('普通股 ROE-PB 法' if model and model['method'] == 'roe-pb' else '股息率法') if method == 'div' else 'PE 法')
    headline = f'{rating}（估值初稿，未认证）：{judgment}；估值：{cname}类{method_txt}，{base_txt}；{why_rt}。仅为研究假设，不构成买卖建议。'

    x = [f'{input_note(s["date"], fallback)}估值初稿（未认证）；{eps_src}。', price_src + '。', fx_note(fc) + f'；证券单位：{models[code]["instrument"]}。']
    if model:
        x.append(mult_note + ('；' + f'dcf-prefill fyh（FCF 收益率历史）now {prefill[code]["fyh"]["now"]}%、分位 {prefill[code]["fyh"]["pct"]}、中位 {prefill[code]["fyh"]["med"]}%（n={prefill[code]["fyh"]["n"]}），现 FCF 收益率低于历史中位' if code in prefill and prefill[code].get('fyh') else '；dcf-prefill 未覆盖该 ADR，无历史倍数分位校准') + '。')
    x.append('经营现金流：2026-10-07 notes.tsv 未见经营现金为负的披露，完整 OCF [MISSING]；cn-itucd 的「经营现金为负封顶观察」本轮无逐家输入，未触发。')
    if flags:
        x.append('数据不稳定标记（评级封顶观察）：' + '；'.join(flags) + '。')
    if capped:
        x.append('评级封顶说明：' + CAP_TEXT[capped] + '。')
    if rating != rule_rating:
        x.append(f'评级覆盖说明：{ov["ratingReason"]}；价格规则结果为{rule_rating}（规则阶梯只产出回避 / 观察 / 条件关注，笔记评级见 {ov["note"]}）。')
    x.append(f'2026-10-07 事实复核评级「{old}」→ 本轮「{rating}」；事实层见 public/research/adr-2026-10-07/{code}.md，本覆盖层只改评级、结论、情景、赔率与纪律。')
    x.append(DISCLAIMER)
    invalid = (f'失效条件：{fo["risk"]}；或下一份财报使供应商前瞻 EPS / 股息下修超过悲观假设，需重算全部情景。' if model else
               f'失效条件：{missing_reason}；补齐可核验输入前不建立情景价。')

    lines = [f'@adr:{code}', f'rt: {rating}', f'h: {headline}']
    lines += [f's: {d["name"]}|{d["prob"]}|{d["assumption"]}|{d["multiple"]}|{d["price"]}|{d["change"]}|{d["trigger"]}' for d in scen]
    lines += [f'ratio: {ratio_line}', *[f'x: {t}' for t in x], f'z: {zone}', f'i: {invalid}']
    for ln in lines:
        assert '\n' not in ln and '`' not in ln and '${' not in ln, (code, ln)
    for d in scen:
        assert all('|' not in v for v in d.values()), code
    blocks.append('\n'.join(lines))
    records.append(dict(code=code, name=patches[code]['name'], cls=cls, cyclical=cls in CYCLICAL, method=('roe-pb' if model and model['method'] == 'roe-pb' else method), price=P, priceDate=s['date'],
                        financialCurrency=fc, epsTTM=eps_t, epsForward=eps_f, dividendRate=q.get('dividendRate'), dividendYield=q.get('dividendYield'),
                        loss=loss, flags=flags, model=model, ratio=ratio, rating=rating, ruleRating=rule_rating, oldRating=old, capped=capped, capReasons=cap_reasons,
                        missing=missing_reason))

TS.write_text('// 由 scripts/review-adr-valuation-2026-10-20.py 生成，勿手改。ADR 66 家估值初稿（未认证）覆盖层：只含 rt/h/s/ratio/x/z/i；SOFI 保留 sofi.ts。\n'
              'export const adrValuationDetails = `\n' + '\n'.join(blocks) + '\n`\n')

dist = Counter(r['rating'] for r in records)
old_dist = Counter(r['oldRating'] for r in records)
caps = Counter(c for r in records for c in r['capReasons'])
(OUT / 'valuation.json').write_text(json.dumps(dict(
    version=VERSION, priceDate=price_range(records), sources=dict(price='src/data/companyMarketSnapshot.json', vendor='public/' + YAHOO_FILE,
                                                    facts='public/research/adr-2026-10-07', prefill='public/data/dcf-prefill.json (published FYH annotations frozen in script at ' + EARNINGS_FROZEN_AT + ')'),
    classes={k: dict(name=v[0], pe=list(v[1:4]), bearOff=v[5], cyclical=k in CYCLICAL) for k, v in CLS.items()},
    dividend=dict(name=DIV[0], yields=list(DIV[1:4]), dpsFactors=[DIV[4], 1, DIV[5]], minYield=DIV_MIN, maxYield=DIV_MAX),
    distribution=dict(sorted(dist.items())), oldDistribution=dict(sorted(old_dist.items())), capReasons=dict(sorted(caps.items())),
    companies=records), ensure_ascii=False, indent=1) + '\n')

buf = io.StringIO()
w = csv.writer(buf, lineterminator='\n')
w.writerow(['code', 'name', 'class', 'method', 'price', 'bear', 'base', 'bull', 'ratio', 'oldRating', 'rating', 'capReasons'])
for r in records:
    pr = r['model']['price'] if r['model'] else [None] * 3
    w.writerow([r['code'], r['name'], r['cls'], r['method'], f'{r["price"]:.2f}', *[f'{v:.2f}' if v is not None else '[MISSING]' for v in pr],
                f'{r["ratio"]:.2f}' if r['ratio'] is not None else '', r['oldRating'], r['rating'], ';'.join(r['capReasons'])])
(OUT / 'summary.csv').write_text(buf.getvalue())

readme = ['# ADR 估值初稿与评级分档（2026-10-20）', '',
          '估值初稿（未认证），仅为研究假设，不构成买卖建议。生成：`python3 scripts/review-adr-valuation-2026-10-20.py`（无联网、无时间戳，重跑输出不变）。', '',
          '## 方法', '',
          '- 覆盖 2026-10-07 ADR 事实复核的 66 家（public/research/adr-2026-10-07/previous.json）；SOFI 保留 src/data/details/sofi.ts 完整研究，不覆盖。',
          f'- 价格：src/data/companyMarketSnapshot.json `adr:<代码>` 的 price/date（本次 {price_range(records)}）；盈利输入冻结于 {EARNINGS_FROZEN_AT}。',
          f'- 盈利基数：{YAHOO_FILE}（snapshot 的 valuationSource）中的 epsTrailingTwelveMonths / epsForward，即供应商 PE 反推的每 ADS 美元 EPS，非公司指引、非一手财报。2026-10-07 input.json 的 quotes 没有 forwardEps 字段，也没有 filings 字段（经 coordinator 确认改用此源）。',
          '- PE 法：与 cn-itucd 相同，EPS = TTM × [max(0.15, 1+(g−off)), 1+g, 1+g+20%]，g 为供应商前瞻相对 TTM 的增速（基准 EPS = epsForward）；价格 = EPS × 类别 PE。',
          f'- 银行 / 券商：股息率法，DPS = 供应商 dividendRate × [{DIV[4]}, 1, {DIV[5]}]，目标股息率 {DIV[1]}/{DIV[2]}/{DIV[3]}%；股息率 <{DIV_MIN:.0f}%（不适用）或 >{DIV_MAX:.0f}%（可能含特别股息）记 [MISSING]。PB–ROE 未用：供应商每 ADS 账面价值口径错乱。',
          '- 赔率 = (Base − P) ÷ (P − Bear)，仅在 Bear < P < Base 时计算；评级阶梯逐条照搬 scripts/review-cn-itucd-2026-10-07.py 214–236 行；TTM 亏损统一「回避」。',
          '- 数据不稳定标记：前瞻 / TTM EPS 比值超出 [0.5, 3]、供应商 PE 与 EPS 不自洽、冻结批次腾讯与 Yahoo 价差 >3%、悲观价 ≥ 现价。',
          '', '## 评级分布', '', '| 评级 | 本轮 | 2026-10-07 |', '| --- | --- | --- |']
for k in sorted(set(dist) | set(old_dist)):
    readme.append(f'| {k} | {dist.get(k, 0)} | {old_dist.get(k, 0)} |')
readme += ['', '## 封顶 / 降级原因', '', '| 原因 | 家数 |', '| --- | --- |'] + [f'| {k} | {v} |' for k, v in sorted(caps.items())]
readme += ['', '逐家明细见 summary.csv 与 valuation.json。']
(OUT / 'README.md').write_text('\n'.join(readme) + '\n')

print('ratings', dict(sorted(dist.items())), 'old', dict(sorted(old_dist.items())))
print('caps', dict(sorted(caps.items())))
