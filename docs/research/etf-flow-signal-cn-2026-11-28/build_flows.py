"""L-059 调研：交易所份额 × 场内不复权收盘价 → 逐只 ETF 日净申购额与规模；检测份额折算 / 拆分；汇总宽基与行业。

只做数据整理与计数，不计算任何收益、回撤、夏普（不复权价格只用于金额换算和折算检测）。

口径（写定于运行前，2026-11-28）：
  flow_{i,t} = (s_{i,t} - s_{i,t-1}) * p_{i,t}      s 为交易所公布份额（T 日日终），p 为 T 日场内收盘价
  aum_{i,t}  = s_{i,t} * p_{i,t}
  t-1 指该 ETF 在交易所文件里的上一条记录；两条记录之间若隔了 >1 个交易所文件日，记为缺口，当日 flow 不计
  上市首条记录不计 flow（份额来自认购，不是二级市场申赎）
  份额折算检测 v2（2026-11-28 按 REVIEW-1 必改 9 改写，替代下面的 v1 写法；v1 只作报告）：
    |ln(s_t/s_{t-1})| > ln 1.5 时，implied ∈ {p_{t-1} / p_n（p_n 为 T 日之后第一个自有收盘价，≤ 14 个自然日）, p_{t-1} / p_t（T 日有自有价时）}；
    (a) |ln(s_t/s_{t-1}) − ln implied| < ln 1.25，或 (b) implied 接近整齐比例 k（对数差 < 0.10）且 (s_t/s_{t-1})/k ∈ [0.67,1.5] → 判为折算，**当日 flow 记 0**，当日价格按 p_t × s_{t-1} / s_t 计（不再用整齐比例 k，
    v1 的 k 有 32/141 次与份额比不符；510500 2015-04-14 折算比例 0.28032483 不在整齐比例表里，v1 记成 −47.88 亿元赎回）
  份额折算检测 v1（2026-11-28 第一次修订，已废弃：交易所份额 T 日变、成交价 T+1 日才调整，原「同日价格」写法一次也检测不到）：
    |ln(s_t/s_{t-1})| > ln 1.5 时，取 T 日之后第一个有价日的收盘价 p_n，implied = p_{t-1} / p_n；
    取最接近 implied 的整齐比例 k ∈ {2,3,4,5,6,8,10,12,15,20,2.5,1/2,1/3,1/4,1/5,1/10,0.4}，若 |ln k − ln implied| < 0.10 且 (s_t/s_{t-1})/k ∈ [0.67,1.5] → 判为折算，
    当日 flow = (s_t − k·s_{t-1}) × p_t / k（只保留折算之外的真实申赎），当日价格按 p_t / k 计
  可疑跳变：|ln r_s| > ln 1.5 但不满足折算条件 → 记录（可能是大额申赎或数据错误），flow 照算，列入清单人工复核
  缺价格：当日无收盘价（停牌或东财无数据）→ 用最近一个不晚于 t 的收盘价（最多回看 5 个交易日），否则 flow 不计并计数
用法：python3 -I build_flows.py <repo root>
"""
import sys, os, gzip, json, csv, io, math, re, collections

ROOT = sys.argv[1]
DER = os.path.join(ROOT, 'data-raw/etf-flow-signal-cn/derived')
RAW = os.path.join(ROOT, 'data-raw/etf-flow-signal-cn/raw')

universe = {u['code']: u for u in json.load(open(os.path.join(DER, 'universe.json')))}
# 分类修正（名称规则漏掉的宽基；黄金 / 货币误入股票类的剔除）——运行前写定
BROAD_EXTRA = re.compile(r'中小|^800ETF|A300|中创|180EW|深主板50|创中盘|创业大盘|创100|500沪市')
NON_EQUITY = re.compile(r'^(平安)?金ETF|快钱|黄金')
for _c, _u in list(universe.items()):
    if NON_EQUITY.search(_u['name']):
        del universe[_c]
    elif _u['cat'] == '行业主题' and BROAD_EXTRA.search(_u['name']):
        _u['cat'] = '宽基'

# 行业映射：名称关键词 → 申万一级（按顺序匹配第一个；风格 / 宽主题不映射）
SW_RULES = [
    (r'红利|价值|成长|低波|质量|央企|国企|ESG|一带一路|基本面|动量|龙头|民企|大湾区|长三角|沪港深|MSCI|治理|责任|超大|等权|上证|深证|中证|创业板|科创|双创', None),
    (r'半导体|芯片|集成电路|消费电子|电子', '电子'),
    (r'新能源车|新能车|智能车|汽车|车联网|智能汽车', '汽车'),
    (r'光伏|电池|储能|锂电|电力设备|电网|新能源|碳中和', '电力设备'),
    (r'医药|医疗|生物|创新药|疫苗|中药|健康|养老', '医药生物'),
    (r'银行', '银行'),
    (r'证券|券商|保险|非银', '非银金融'),
    (r'地产|房地产', '房地产'),
    (r'军工|国防|航天|航空', '国防军工'),
    (r'计算机|软件|云计算|信创|大数据|人工智能|AI|金融科技|网络安全|信息安全|互联网|数字经济|信息技术|科技', '计算机'),
    (r'通信|5G|通讯', '通信'),
    (r'传媒|游戏|动漫|影视|文娱', '传媒'),
    (r'食品|饮料|白酒|酒', '食品饮料'),
    (r'家电', '家用电器'),
    (r'煤炭', '煤炭'),
    (r'钢铁', '钢铁'),
    (r'有色|稀土|矿业|稀有金属|黄金股|金属', '有色金属'),
    (r'化工', '基础化工'),
    (r'建材|水泥', '建筑材料'),
    (r'基建|建筑', '建筑装饰'),
    (r'机械|机器人|装备|工业母机', '机械设备'),
    (r'农业|养殖|畜牧|农牧|粮食|种业', '农林牧渔'),
    (r'电力|公用|绿电', '公用事业'),
    (r'交运|物流|航运|港口|运输', '交通运输'),
    (r'石油|油气|石化', '石油石化'),
    (r'环保', '环保'),
    (r'旅游|酒店', '社会服务'),
    (r'零售|商贸', '商贸零售'),
    (r'消费', '消费(混合)'),
    (r'金融', '金融(混合)'),
    (r'能源|资源|周期', '周期(混合)'),
]
def sw_of(name):
    for pat, sw in SW_RULES:
        if re.search(pat, name):
            return sw
    return '未映射'

PRICE_SRC = collections.Counter()
NICE = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 2.5, 1/2, 1/3, 1/4, 1/5, 1/10, 0.4]

def load_prices(code):
    f = os.path.join(RAW, 'em-kline', f'{code}.json.gz')
    out = {}
    if os.path.exists(f):
        j = json.loads(gzip.open(f).read())
        kl = (j.get('data') or {}).get('klines') or []
        out = {k[:10]: float(k.split(',')[1]) for k in kl if float(k.split(',')[1]) > 0}
    if not out:  # 东财为空（多为已退市）→ 新浪日 K
        g = os.path.join(RAW, 'sina-kline', f'{code}.json.gz')
        if os.path.exists(g):
            kl = json.loads(gzip.open(g).read() or b'null') or []
            out = {r['day'][:10]: float(r['close']) for r in kl if float(r['close']) > 0}
            if out:
                PRICE_SRC['sina'] += 1
    elif out:
        PRICE_SRC['em'] += 1
    return out or None

# 读份额
shares = collections.defaultdict(list)  # code -> [(date, s, ex, name)]
file_days = {'SH': [], 'SZ': []}
cov = json.load(open(os.path.join(DER, 'coverage.json')))
file_days['SH'] = sorted(cov['sseDays']); file_days['SZ'] = sorted(cov['szseDays'])
with gzip.open(os.path.join(DER, 'shares.csv.gz'), 'rt') as fh:
    for r in csv.DictReader(fh):
        if r['code'] in universe:
            shares[r['code']].append((r['date'], int(r['shares']), r['ex'], r['name']))
pos = {ex: {d: k for k, d in enumerate(v)} for ex, v in file_days.items()}

rows = []  # date, code, cat, sw, flow_yuan, aum_yuan, aum_prev_yuan
splits, jumps, gaps, noprice, first_days = [], [], 0, 0, 0
no_kline = []
for code, recs in shares.items():
    u = universe[code]; sw = sw_of(u['name']) if u['cat'] == '行业主题' else '宽基'
    px = load_prices(code)
    if px is None or not px:
        no_kline.append(code); continue
    pdates = sorted(px)
    import bisect
    def price_at(d):
        k = bisect.bisect_right(pdates, d) - 1
        if k < 0:
            return None
        # 最多回看约 5 个交易日（按自然日 ≤ 9 天近似）
        import datetime as _D
        lag = (_D.date.fromisoformat(d) - _D.date.fromisoformat(pdates[k])).days
        return px[pdates[k]] if lag <= 9 else None
    def next_price(d):
        k = bisect.bisect_right(pdates, d)
        if k >= len(pdates):
            return None
        import datetime as _D
        lag = (_D.date.fromisoformat(pdates[k]) - _D.date.fromisoformat(d)).days
        return px[pdates[k]] if lag <= 14 else None
    recs.sort()
    prev = None
    for d, s, ex, name in recs:
        p = price_at(d)
        if prev is None:
            first_days += 1
            prev = (d, s, ex, p); continue
        pd_, ps, pex, pp = prev
        P = pos[ex]
        if ex != pex or P[d] - P[pd_] != 1:
            gaps += 1; prev = (d, s, ex, p); continue
        if p is None:
            noprice += 1; prev = (d, s, ex, p); continue
        flow = (s - ps) * p
        p_eff = p
        own = d in px
        if ps > 0 and s > 0 and pp:
            ls = math.log(s / ps)
            if abs(ls) > math.log(1.5):
                # 折算 / 拆分（v2，REVIEW-1 必改 9）：交易所份额 T 日变、成交价 T+1 日才调整。
                # 用 T 日之后第一个自有收盘价 p_n 推出价格比例 implied = p_{t-1} / p_n（同时试 T 日自有价 p_t / p_{t-1}）；
                # 份额比与任一价格比例的对数差 < 0.10 → 判为折算，当日 flow 记 0，当日价格按 p_t × s_{t-1} / s_t 计。
                pn = next_price(d)
                cands = []
                if pn:
                    cands.append(('next', pp / pn))
                if own:
                    cands.append(('same', pp / p))
                hit = None
                for lab, implied in cands:   # (a) 份额比与价格比例相符（容差 ln 1.25，覆盖 ±20% 涨跌幅板块当日波动）
                    if abs(ls - math.log(implied)) < math.log(1.25):
                        hit = (lab, implied); break
                if hit is None:              # (b) v1 条件：价格比例接近整齐比例 k，且份额比 / k ∈ [0.67, 1.5]（折算当日另有大额申赎）
                    for lab, implied in cands:
                        kk = min(NICE, key=lambda q: abs(math.log(q) - math.log(implied)))
                        if abs(math.log(kk) - math.log(implied)) < 0.10 and 0.67 <= (s / ps) / kk <= 1.5:
                            hit = (lab + '-nice', implied); break
                if hit:
                    # 旧写法（整齐比例残差）只作报告
                    cand = min(NICE, key=lambda q: abs(math.log(q) - math.log(hit[1])))
                    resid_old = (s - cand * ps) * (p / cand) if abs(math.log(cand) - math.log(hit[1])) < 0.10 else None
                    flow = 0.0
                    p_eff = p * ps / s
                    splits.append({'date': d, 'code': code, 'name': u['name'], 'ex': ex, 'cat': u['cat'], 'share_ratio': round(s / ps, 6),
                                   'price_ratio': round(1 / hit[1], 6), 'basis': hit[0], 'own_price_t': own,
                                   'nice_k_old': cand, 'residual_flow_old_yi': None if resid_old is None else round(resid_old / 1e8, 2)})
                else:
                    jumps.append({'date': d, 'code': code, 'name': u['name'], 'ex': ex, 'cat': u['cat'], 'share_ratio': round(s / ps, 4),
                                  'price_ratio': round(p / pp, 4), 'own_price_t': own, 'next_price_ratio': None if not pn else round(pn / pp, 4),
                                  'flow_yi': round(flow / 1e8, 2), 'aum_prev_yi': round(ps * pp / 1e8, 2)})
        rows.append((d, code, u['cat'], sw, flow, s * p_eff, ps * (pp or p)))
        prev = (d, s, ex, p_eff)

rows.sort()
with gzip.open(os.path.join(DER, 'flows.csv.gz'), 'wt') as fh:
    w = csv.writer(fh); w.writerow(['date', 'code', 'cat', 'sw', 'flow_yuan', 'aum_yuan', 'aum_prev_yuan'])
    for r in rows:
        w.writerow([r[0], r[1], r[2], r[3], round(r[4]), round(r[5]), round(r[6])])

# 日度汇总：宽基（全部 / 仅上交所）与行业
agg = collections.defaultdict(lambda: collections.defaultdict(float))
for d, code, cat, sw, f, a, ap in rows:
    key = 'broad' if cat == '宽基' else 'industry'
    ex = universe[code]['ex']
    agg[d][key + '_flow'] += f; agg[d][key + '_aum_prev'] += ap; agg[d][key + '_aum'] += a
    if ex == 'SH':
        agg[d][key + '_sh_flow'] += f; agg[d][key + '_sh_aum_prev'] += ap
with open(os.path.join(DER, 'daily-agg.csv'), 'w') as fh:
    keys = ['broad_flow', 'broad_aum_prev', 'broad_aum', 'broad_sh_flow', 'broad_sh_aum_prev', 'industry_flow', 'industry_aum_prev', 'industry_aum', 'industry_sh_flow', 'industry_sh_aum_prev']
    fh.write('date,' + ','.join(keys) + '\n')
    for d in sorted(agg):
        fh.write(d + ',' + ','.join(str(round(agg[d][k])) for k in keys) + '\n')

maps = collections.Counter(sw_of(u['name']) for u in universe.values() if u['cat'] == '行业主题')
summary = {'n_universe': len(universe), 'n_with_shares': len(shares), 'no_kline': no_kline, 'n_no_kline': len(no_kline),
           'flow_rows': len(rows), 'first_days_skipped': first_days, 'gap_days_skipped': gaps, 'noprice_days_skipped': noprice,
           'n_splits': len(splits), 'splits': splits, 'n_jumps': len(jumps), 'jumps_top': sorted(jumps, key=lambda x: -abs(x['flow_yi']))[:60], 'jumps_all': jumps,
           'sw_mapping_counts': dict(maps.most_common()), 'price_source_counts': dict(PRICE_SRC)}
json.dump(summary, open(os.path.join(DER, 'build-summary.json'), 'w'), ensure_ascii=False, indent=1)
print({k: v for k, v in summary.items() if k not in ('splits', 'jumps_top', 'no_kline')})
print('splits sample', splits[:10])
