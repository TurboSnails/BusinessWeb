"""replicate.py — R17「看得见成本和锁定期的主力」独立复现
严格独立于 research-py/factorlab/events.py 和 R17_run.py。
只用 numpy/pandas 直接读 parquet，参考 R16 的 replicate.py 结构（路径已改为本机）。

用法：
  python replicate.py count   # 只打印事件个数，不计算任何收益（规则冻结前用这个）
  python replicate.py run     # 计算 ex_net 均值、NW t（写好，勿在规则冻结前执行）

规格来源：docs/research/zhuli-footprint-2026-12-08/PLAN.md 第二、三节。
成本参数来源：research-py/factorlab/backtest.py（CostModel / SlippageModel）。
代码分桶来源：research-py/factorlab/guard.py（code_bucket / split_codes）。
"""

import sys
import re
import hashlib
import numpy as np
import pandas as pd

# ── 路径 ──────────────────────────────────────────────────────────────────────
B = '/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/factor-data/cn/'

MODE = sys.argv[1] if len(sys.argv) > 1 else 'count'
assert MODE in ('count', 'run'), f"未知模式 {MODE!r}，请用 count 或 run"

# ── 价格面板 ──────────────────────────────────────────────────────────────────
print("loading prices...", flush=True)
PRICE_COLS = ['date', 'code', 'open', 'open_adj', 'close', 'close_adj',
              'ref_close', 'limit_ratio', 'limit_up', 'is_suspended',
              'is_st', 'mcap_float', 'amount', 'volume']
p = pd.read_parquet(B + 'prices.parquet', columns=PRICE_COLS)
p = p[p.date < '2023-11-01']

# 探索区：sha256(code) 前 8 hex / 16^8 < 0.7（同 guard.code_bucket）
def code_bucket(code: str) -> float:
    return int(hashlib.sha256(str(code).encode()).hexdigest()[:8], 16) / 16 ** 8

expl_codes = set(p[p.code.map(code_bucket) < 0.7].code.unique())
print(f"prices loaded: {len(p)} rows, {p.code.nunique()} stocks, "
      f"explore-zone codes: {len(expl_codes)}")

# 分析面板用截止 2023-11-01 的日期；但解禁日可能落在面板之后（如 2023-11 至 2024-xx），
# 因此单独维护一个完整交易日历，用于 H2 解禁日 → known_date 的反向计算。
dates_all = np.sort(pd.read_parquet(B + 'prices.parquet', columns=['date'])
                    .date.unique()).astype('datetime64[ns]')

dates = np.sort(p.date.unique()).astype('datetime64[ns]')
T = len(dates)
codes = np.array(sorted(p.code.unique()))
N = len(codes)
cidx = {c: i for i, c in enumerate(codes)}

di = np.searchsorted(dates, p.date.values.astype('datetime64[ns]'))
ci = p.code.map(cidx).values


def W(col, fill=None, dt=float):
    a = np.full((T, N), np.nan if fill is None else fill, dtype=dt)
    v = p[col]
    v = v.astype(float).values if fill is None else v.fillna(bool(fill)).astype(bool).values
    a[di, ci] = v
    return a


oa = W('open_adj')
op = W('open')
cl = W('close')          # 不复权收盘（H3 价格比；H2 adj factor 分母）
ca = W('close_adj')
rc = W('ref_close')
lr = W('limit_ratio')
amt = W('amount')
vol = W('volume')
mc = W('mcap_float')
susp = W('is_suspended', False, bool)
st   = W('is_st',        False, bool)
lu   = W('limit_up',     False, bool)

has = np.zeros((T, N), bool)
has[di, ci] = True
cnt = np.cumsum(~np.isnan(ca), axis=0)
medprev = pd.DataFrame(amt).shift(1).rolling(20, min_periods=10).median().values

# ── 股票池 ────────────────────────────────────────────────────────────────────
elig = (cnt >= 120) & ~st & ~susp & has & (vol > 0) & (medprev >= 3e6) & ~np.isnan(mc)
mcm  = np.where(elig, mc, np.nan)
q30  = np.nanquantile(mcm, 0.3, axis=1)
elig &= (mc > q30[:, None])
# 包含边界版（mc >= q30，报告对照组用）
elig_incl = (cnt >= 120) & ~st & ~susp & has & (vol > 0) & (medprev >= 3e6) & ~np.isnan(mc)
elig_incl &= (mc >= q30[:, None])

limup = np.round(rc * (1 + lr), 2)
limdn = np.round(rc * (1 - lr), 2)
lrnan = np.isnan(lr) | np.isnan(rc)
buyable  = has & ~susp & (vol > 0) & ~np.isnan(oa) & ~np.isnan(op) & \
           ~(~lrnan & (np.round(op, 2) >= limup))
sellable = has & ~susp & ~np.isnan(oa) & ~np.isnan(op) & \
           ~(~lrnan & (np.round(op, 2) <= limdn))

dd  = dates.astype('datetime64[D]')
CUT = np.datetime64('2023-10-01')

# ── 成本（来自 backtest.py 的 DEFAULT_COSTS / DEFAULT_SLIPPAGE）────────────────
# CN_STAMP：单边印花税历史税率，按生效日升序，早于首条用首条
_CN_STAMP = (
    ('1997-05-12', 0.005, 0.005), ('1998-06-12', 0.004, 0.004),
    ('2001-11-16', 0.002, 0.002), ('2005-01-24', 0.001, 0.001),
    ('2007-05-30', 0.003, 0.003), ('2008-04-24', 0.001, 0.001),
    ('2008-09-19', 0.0,   0.001), ('2023-08-28', 0.0,   0.0005),
)

def _stamp(d64, side):
    b, s = _CN_STAMP[0][1], _CN_STAMP[0][2]
    for start, sb, ss in _CN_STAMP:
        if d64 >= np.datetime64(start, 'D'):
            b, s = sb, ss
    return b if side == 'b' else s

dd_D = dates.astype('datetime64[D]')
stb = np.array([_stamp(d, 'b') for d in dd_D])
sts = np.array([_stamp(d, 's') for d in dd_D])

# 滑点：前 20 日成交额中位数分档，同 backtest.DEFAULT_SLIPPAGE['cn']
def _slip(m):
    return np.where(np.isnan(m), 0.004,
           np.where(m >= 1e9, 0.0005,
           np.where(m >= 2e8, 0.001,
           np.where(m >= 5e7, 0.002, 0.004))))

slp = _slip(medprev)   # 单边滑点矩阵

COMM  = 0.00025   # 佣金
TRANS = 0.00001   # 过户费（双边中的另一项，backtest.py other=0.00001）

# ── 辅助：next_td_idx ─────────────────────────────────────────────────────────
def next_td_idx(d_ns_arr):
    """datetime64[ns] 数组 → 其后第一个交易日索引（side='left'，即 >= d）；越界返回 -1。"""
    idx = np.searchsorted(dates, d_ns_arr, side='left')
    return np.where(idx < T, idx, -1)


def add_months_vec(ts_arr, months_arr):
    """pandas Timestamp 数组 + 整数月数（逐元素）→ datetime64[ns] 数组（NaT if NaN）。"""
    out = []
    for ts, m in zip(ts_arr, months_arr):
        if pd.isna(ts) or pd.isna(m):
            out.append(pd.NaT)
        else:
            out.append(pd.Timestamp(ts) + pd.DateOffset(months=int(round(m))))
    return pd.to_datetime(out).values  # datetime64[ns]


# ── 资产类定增识别 ─────────────────────────────────────────────────────────────
_ASSET_PAT = re.compile(r'重组管理办法|市场参考价|购买资产|资产购买|发行股份购买|吸收合并|换股')


def is_asset_text(iw, pp):
    text = str(iw or '') + ' ' + str(pp or '')
    return bool(_ASSET_PAT.search(text))


# ══════════════════════════════════════════════════════════════════════════════
# H1：基金到冷门公司实地调研（深市 00/30，IS_SOURCE=1）
# ══════════════════════════════════════════════════════════════════════════════
print("\n── H1 ──────────────────────────────────────────────────────────────────")
jgdy = pd.read_parquet(B + 'jgdy_event.parquet')
print(f"[0] jgdy_event rows (is_source=1): {len(jgdy)}")

# ── 建立全量回看索引（所有 is_source=1 事件，不限方式 / 市场，用于「前 250 TD 调研天数」计数）
# 映射规则：先 left（要求精确 trading-day），否则 right-1（上一个 TD）
_all_ns_lb = jgdy[['code', 'ann_date']].drop_duplicates().copy()
_all_ns_lb['ann_date'] = pd.to_datetime(_all_ns_lb['ann_date'])
_lb_ns = _all_ns_lb['ann_date'].values.astype('datetime64[ns]')
_lb_ti_L = np.searchsorted(dates, _lb_ns, side='left')
_lb_exact = (_lb_ti_L < T) & (dates[np.clip(_lb_ti_L, 0, T - 1)] == _lb_ns)
_lb_ti_R = np.searchsorted(dates, _lb_ns, side='right') - 1
_lb_ti = np.where(_lb_exact, _lb_ti_L, np.where(_lb_ti_R >= 0, _lb_ti_R, -1))
_all_ns_lb['t_idx'] = _lb_ti
_all_ns_lb = _all_ns_lb[_all_ns_lb['t_idx'] >= 0]
# 构建 code → sorted t_idx 数组字典（每天去重：groupby 后 unique）
_lb_dict: dict = {}
for _code, _grp in _all_ns_lb.groupby('code'):
    _lb_dict[_code] = np.sort(_grp['t_idx'].unique())

# (1) 00/30 开头
jgdy1 = jgdy[jgdy['code'].str.startswith(('00', '30'))].copy()
print(f"[1] 00/30 开头: {len(jgdy1)}")

# (2) 从 jgdy_detail 判断「当日任一调研的 way 包含目标方式」
# jgdy_event.way 只存了第一行，严格要用明细判断
print("  loading jgdy_detail...", flush=True)
_detail = pd.read_parquet(B + 'jgdy_detail.parquet',
                          columns=['code', 'ann_date', 'way', 'is_source'])
_detail1 = _detail[_detail['is_source'] == '1'].copy()
_WAY_PAT = r'特定对象调研|现场参观|实地调研|现场调研'
_target = (_detail1[_detail1['way'].fillna('').str.contains(_WAY_PAT)]
           [['code', 'ann_date']].drop_duplicates())
_target['_has_tway'] = True
jgdy1 = jgdy1.merge(_target, on=['code', 'ann_date'], how='left')
jgdy1['_has_tway'] = jgdy1['_has_tway'].fillna(False)
print(f"[2] after merging target-way from detail")

# (3) 合并同股票同公告日（n_fund 求和、ann_lag_days 取最大、方式任一包含）
grp_h1 = (jgdy1.groupby(['code', 'ann_date'], as_index=False)
          .agg(n_fund_sum=('n_fund', 'sum'),
               ann_lag_max=('ann_lag_days', 'max'),
               has_tway=('_has_tway', 'any')))
print(f"[3] groups (code, ann_date): {len(grp_h1)}")

# (4) 目标调研方式
grp_h1 = grp_h1[grp_h1['has_tway']].copy()
print(f"[4] has target way: {len(grp_h1)}")

# (5) n_fund ≥ 3
grp_h1 = grp_h1[grp_h1['n_fund_sum'] >= 3].copy()
print(f"[5] n_fund ≥ 3: {len(grp_h1)}")

# (6) 0 ≤ ann_lag ≤ 5
grp_h1 = grp_h1[(grp_h1['ann_lag_max'] >= 0) & (grp_h1['ann_lag_max'] <= 5)].copy()
print(f"[6] 0 ≤ ann_lag ≤ 5: {len(grp_h1)}")

# (7) ann_date 映射到 t_idx（要求精确交易日，side='left' + exact check）
grp_h1['ann_date'] = pd.to_datetime(grp_h1['ann_date'])
_h1_ns = grp_h1['ann_date'].values.astype('datetime64[ns]')
_h1_ti = np.searchsorted(dates, _h1_ns, side='left')
_h1_exact = (_h1_ti < T) & (dates[np.clip(_h1_ti, 0, T - 1)] == _h1_ns)
grp_h1 = grp_h1[_h1_exact].copy()
t_h1 = _h1_ti[_h1_exact]
print(f"[7] ann_date is trading day: {len(grp_h1)}")

# (8) ann_date ≥ 2015-01-01 且 t_idx ≥ 250
_h1_start = ((grp_h1['ann_date'].values >= np.datetime64('2015-01-01', 'ns'))
             & (t_h1 >= 250))
grp_h1 = grp_h1[_h1_start].copy()
t_h1 = t_h1[_h1_start]
print(f"[8] ann_date ≥ 2015-01-01 & t_idx ≥ 250: {len(grp_h1)}")

# (9) 探索区代码
grp_h1 = grp_h1[grp_h1['code'].isin(expl_codes)].copy()
t_h1 = np.searchsorted(dates, grp_h1['ann_date'].values.astype('datetime64[ns]'),
                       side='left')
print(f"[9] 探索区 code_bucket<0.7: {len(grp_h1)}")

# (10) known_date < 2023-10-01
_h1_cut = dd_D[t_h1] < np.datetime64('2023-10-01', 'D')
grp_h1 = grp_h1[_h1_cut].copy()
t_h1 = t_h1[_h1_cut]
print(f"[10] known_date < 2023-10-01: {len(grp_h1)}")

# (11) 公告日前 250 TD 内该股调研公告天数 ≤ 1（全量 is_source=1，不限方式和市场）
#  对候选事件统计 [t_i-250, t_i-1] 窗口内该股的唯一调研天数
_EMPTY = np.array([], dtype=int)  # fallback for codes with no prior surveys
_freq_arr = np.array([
    int(np.searchsorted(_lb_dict.get(_c, _EMPTY), _t - 1, side='right') -
        np.searchsorted(_lb_dict.get(_c, _EMPTY), _t - 250, side='left'))
    for _c, _t in zip(grp_h1['code'].values, t_h1)
], dtype=int)
grp_h1 = grp_h1[_freq_arr <= 1].copy()
t_h1 = t_h1[_freq_arr <= 1]
print(f"[11] 前 250 TD 调研天数 ≤ 1: {len(grp_h1)}")

# (12) 距上次触发 ≥ 60 TD（按代码、公告日排序，逐行检查）
grp_h1 = grp_h1.sort_values(['code', 'ann_date']).reset_index(drop=True)
t_h1 = np.searchsorted(dates,
                       grp_h1['ann_date'].values.astype('datetime64[ns]'),
                       side='left')
_keep_h1 = []
_last_t: dict = {}
for _c, _t in zip(grp_h1['code'].values, t_h1):
    if _t - _last_t.get(_c, -9999) >= 60:
        _keep_h1.append(True)
        _last_t[_c] = _t
    else:
        _keep_h1.append(False)
_keep_h1 = np.array(_keep_h1, bool)
grp_h1 = grp_h1[_keep_h1].copy()
t_h1 = t_h1[_keep_h1]
print(f"[12] 距上次触发 ≥ 60 TD: {len(grp_h1)}")

# ── 年份分布 & 进池检查 ───────────────────────────────────────────────────────
h1_ev = pd.DataFrame({
    'code': grp_h1['code'].values,
    'known': grp_h1['ann_date'].values,
    't_idx': t_h1,
})
h1_ev['c_idx'] = h1_ev['code'].map(cidx)
h1_ev = h1_ev.dropna(subset=['c_idx']).copy()
h1_ev['c_idx'] = h1_ev['c_idx'].astype(int)
h1_ev['year'] = pd.to_datetime(h1_ev['known']).dt.year
print(f"\nH1 探索区事件数 (known_date < 2023-10-01): {len(h1_ev)}")
print(f"H1 年份分布: {h1_ev['year'].value_counts().sort_index().to_dict()}")

n_total_h1 = len(h1_ev)
in_elig_h1 = elig[h1_ev['t_idx'].values, h1_ev['c_idx'].values]
n_elig_h1 = in_elig_h1.sum()
h1_pool = h1_ev[in_elig_h1].copy()
e_arr_h1 = h1_pool['t_idx'].values + 1
ok_e_h1 = e_arr_h1 < T
h1_pool2 = h1_pool.iloc[np.where(ok_e_h1)[0]].copy()
e2_h1 = e_arr_h1[ok_e_h1]
n_buyable_h1 = buyable[e2_h1, h1_pool2['c_idx'].values].sum()
print(f"H1 各状态: total={n_total_h1} → in_pool(elig)={n_elig_h1} "
      f"→ t+1 valid={len(h1_pool2)} → buyable={n_buyable_h1}")


# ══════════════════════════════════════════════════════════════════════════════
# H2：定增机构锁在破发价下
# ══════════════════════════════════════════════════════════════════════════════
print("\n── H2 ──────────────────────────────────────────────────────────────────")
seo = pd.read_parquet(B + 'seo.parquet')
print(f"[0] raw seo rows: {len(seo)}")

# (1) 定向增发
seo = seo[seo['seo_type_code'].astype(str) == '1'].copy()
print(f"[1] 定向增发: {len(seo)}")

# (2) 剔除发行股份购买资产类（issue_way + price_principle 文本）
asset_mask = seo.apply(
    lambda r: is_asset_text(r.get('issue_way'), r.get('price_principle')), axis=1)
seo = seo[~asset_mask].copy()
print(f"[2] 剔除资产类: {len(seo)}")

# (3) 认购对象 >= 3 名：「等 N 名」优先，否则按分隔符数名单
# 注意：seo.parquet 里 n_subscribers 用旧解析（只认「等 N 名」），覆盖率仅 ~3%，
# 此处总是从 issue_object 重新计算（独立实现，与 parse_seo 对齐但不依赖其输出）。
def _n_sub(s):
    if pd.isna(s) or str(s).strip() in ('', 'None'):
        return np.nan
    m = re.search(r'等\s*(\d+)\s*名', str(s))
    if m:
        return float(m.group(1))
    parts = [x.strip() for x in re.split(r'[,，、;；]', str(s)) if x.strip()]
    return float(len(parts)) if parts else np.nan

seo['_n_sub_recomp'] = seo['issue_object'].apply(_n_sub)
seo = seo[seo['_n_sub_recomp'] >= 3].copy()
print(f"[3] 认购对象 >= 3: {len(seo)}")

# (4) listing_date、issue_price、lockin_min_months 有效
seo = seo.dropna(subset=['listing_date', 'issue_price', 'lockin_min_months']).copy()
print(f"[4] dropna(listing/price/lockin): {len(seo)}")

# (5) 探索区代码
seo = seo[seo['code'].isin(expl_codes)].copy()
print(f"[5] 探索区 code_bucket<0.7: {len(seo)}")

# (6) 解禁日 = listing_date + lockin_min_months 个月（日历月）→ 后移第一个交易日
# 注意：解禁日可能在分析面板截止（2023-10-31）之后，但 known_date = 解禁前 60 交易日
# 仍可能落在探索区内。因此先在完整日历（dates_all）里定位解禁日索引，
# 再向前数 60 个交易日得到 known_date，最后映射回分析面板（dates）的行索引。
T_all = len(dates_all)

def next_td_idx_all(d_ns_arr):
    idx = np.searchsorted(dates_all, d_ns_arr, side='left')
    return np.where(idx < T_all, idx, -1)

unlock_ns  = add_months_vec(seo['listing_date'].values, seo['lockin_min_months'].values)
unlock_ti_all = next_td_idx_all(unlock_ns)        # 解禁日在完整日历里的索引

# known_date = 解禁前第 60 个交易日（在完整日历里回数）
known_ti_all = unlock_ti_all - 60
valid_kn = (unlock_ti_all >= 0) & (known_ti_all >= 0) & (known_ti_all < T_all)
seo          = seo[valid_kn].copy()
unlock_ti_all = unlock_ti_all[valid_kn]
known_ti_all  = known_ti_all[valid_kn]

# known_date 的日期
known_ns = dates_all[known_ti_all]                 # datetime64[ns]
known_d  = known_ns.astype('datetime64[D]')

# 把 known_date 映射到分析面板（dates，截至 2023-10-31）的索引
known_ti = np.searchsorted(dates, known_ns, side='left')
valid_in_panel = (known_ti < T) & (dates[np.clip(known_ti, 0, T-1)] == known_ns)
seo          = seo[valid_in_panel].copy()
unlock_ti_all = unlock_ti_all[valid_in_panel]
known_ti_all  = known_ti_all[valid_in_panel]
known_ns      = known_ns[valid_in_panel]
known_d       = known_d[valid_in_panel]
known_ti      = known_ti[valid_in_panel]
print(f"[6] valid known_date (in panel, unlock idx − 60): {len(seo)}")

# known_d already set from dates_all above (don't re-derive from dd_D which is panel-only)

# (7) known_date < 2023-10-01
mask_cut     = known_d < np.datetime64('2023-10-01', 'D')
seo          = seo[mask_cut].copy()
unlock_ti_all = unlock_ti_all[mask_cut]
known_ti_all  = known_ti_all[mask_cut]
known_ns      = known_ns[mask_cut]
known_d       = known_d[mask_cut]
known_ti      = known_ti[mask_cut]
print(f"[7] known_date < 2023-10-01: {len(seo)}")

# (8) 复权发行价 = issue_price × adj_factor
# adj_factor = close_adj/close 在「上市日或之前最近一个 close 有效的交易日」的值。
# 实现：先构建全截面 adj_ratio 矩阵（close <= 0 置 NaN），沿时间轴 ffill（向前填充），
# 再在 listing_date（或其后第一个交易日）读取填充后的值。
# 上市日停牌 / close 缺失时，自动回退到停牌前最后有效值。
print("  building ffill adj_ratio...", flush=True)
# cl: T×N 不复权收盘；ca: T×N 复权收盘。close <=0 视为无效。
adj_ratio_raw = np.where(cl > 0, ca / cl, np.nan)   # (T, N)
# ffill：用 pandas DataFrame 沿 axis=0（时间轴）向前填充
adj_ratio_ff = pd.DataFrame(adj_ratio_raw).ffill(axis=0).values  # (T, N)

ci_h2 = seo['code'].map(cidx).fillna(-1).astype(int).values
listing_ns = pd.to_datetime(seo['listing_date'].values).values  # ns
# 取上市日或其后第一个交易日（side='left' → 第一个 >= listing_date 的交易日）
listing_ti = next_td_idx(listing_ns)

valid_li = (listing_ti >= 0) & (ci_h2 >= 0)
li_safe  = np.where(valid_li, listing_ti, 0)
ci_safe  = np.where(valid_li, ci_h2, 0)

# 读取 ffill 后的 adj_ratio
adj_factor = np.where(valid_li, adj_ratio_ff[li_safe, ci_safe], np.nan)
adj_ip     = seo['issue_price'].values.astype(float) * adj_factor  # 复权发行价

# (9) 破发条件：close_adj[known_date] ≤ 0.95 × 复权发行价
kn_safe    = np.where(known_ti >= 0, known_ti, 0)
ca_at_kn   = np.where((known_ti >= 0) & (ci_h2 >= 0), ca[kn_safe, ci_safe], np.nan)
broken     = (~np.isnan(ca_at_kn)) & (~np.isnan(adj_ip)) & (ca_at_kn <= 0.95 * adj_ip)

seo_h2   = seo[broken].copy()
known_ti_h2 = known_ti[broken]
known_d_h2  = known_d[broken]
ci_h2_ok    = ci_h2[broken]
print(f"[8] 破发条件 (adj_close ≤ 0.95×adj_issue): {len(seo_h2)}")

# ── 年份分布 & 进池检查 ───────────────────────────────────────────────────────
h2_ev = pd.DataFrame({
    'code': seo_h2['code'].values,
    'known': known_d_h2.astype('datetime64[ns]'),
    't_idx': known_ti_h2,
    'c_idx': ci_h2_ok,
})
h2_ev['year'] = pd.to_datetime(h2_ev['known']).dt.year
print(f"\nH2 探索区事件数 (known_date < 2023-10-01): {len(h2_ev)}")
print(f"H2 年份分布: {h2_ev['year'].value_counts().sort_index().to_dict()}")

n_total_h2 = len(h2_ev)
in_elig_h2 = elig[h2_ev['t_idx'].values, h2_ev['c_idx'].values]
n_elig_h2  = in_elig_h2.sum()
h2_pool    = h2_ev[in_elig_h2].copy()
e_arr_h2   = h2_pool['t_idx'].values + 1
ok_e_h2    = e_arr_h2 < T
h2_pool2   = h2_pool.iloc[np.where(ok_e_h2)[0]].copy()
e2_h2      = e_arr_h2[ok_e_h2]
n_buyable_h2 = buyable[e2_h2, h2_pool2['c_idx'].values].sum()
print(f"H2 各状态: total={n_total_h2} → in_pool(elig)={n_elig_h2} "
      f"→ t+1 valid={len(h2_pool2)} → buyable={n_buyable_h2}")


# ══════════════════════════════════════════════════════════════════════════════
# H3：员工持股买完
# ══════════════════════════════════════════════════════════════════════════════
print("\n── H3 ──────────────────────────────────────────────────────────────────")
esop = pd.read_parquet(B + 'esop_event.parquet')
print(f"[0] raw esop_event rows: {len(esop)}")

# (1) kind == 'complete'
esop = esop[esop['kind'] == 'complete'].copy()
print(f"[1] kind==complete: {len(esop)}")

# (2) text_parsed（JSON ok 字段）
esop = esop[esop['text_parsed'].fillna(False).astype(bool)].copy()
print(f"[2] text_parsed: {len(esop)}")

# (3) stock_source：含「二级市场」且不含「回购」「定增」「股东转让」
esop = esop[esop['stock_source'].fillna('').str.contains('二级市场')].copy()
esop = esop[~esop['stock_source'].fillna('').str.contains('回购|定增|股东转让')].copy()
print(f"[3] stock_source 二级市场 & 无回购/定增/转让: {len(esop)}")

# (4) 标题不含「非交易过户」
esop = esop[~esop['title'].fillna('').str.contains('非交易过户')].copy()
print(f"[4] title 无非交易过户: {len(esop)}")

# (5) lock_months >= 12
esop = esop[esop['lock_months'].fillna(0) >= 12].copy()
print(f"[5] lock_months >= 12: {len(esop)}")

# (6) avg_price > 0
esop = esop[esop['avg_price'].fillna(0) > 0].copy()
print(f"[6] avg_price > 0: {len(esop)}")

# (7) 同股票 120 自然日内只取第一条完成公告
esop['ann_date'] = pd.to_datetime(esop['ann_date'])
esop = esop.sort_values(['code', 'ann_date']).reset_index(drop=True)
keep = []
last_date_map = {}
for row in esop.itertuples(index=False):
    c, d = row.code, row.ann_date
    ld = last_date_map.get(c)
    if ld is None or (d - ld).days > 120:
        keep.append(True)
        last_date_map[c] = d
    else:
        keep.append(False)
esop = esop[keep].copy()
print(f"[7] 120-day dedup per stock: {len(esop)}")

# (8) 探索区代码
esop = esop[esop['code'].isin(expl_codes)].copy()
print(f"[8] 探索区 code_bucket<0.7: {len(esop)}")

# (9) known_date = ann_date；找价格面板行索引
#     ann_date 可以是周末/节假日（巨潮披露不限工作日）→ 用 side='right'-1 取当日或之前
#     最近一个交易日，同 R16 replicate.py 的信号日约定。
ann_ns = esop['ann_date'].values.astype('datetime64[ns]')
t_idx_raw = np.searchsorted(dates, ann_ns, side='right') - 1
valid_t = t_idx_raw >= 0
esop     = esop[valid_t].copy()
t_idx_h3 = t_idx_raw[valid_t]
print(f"[9] valid t_idx (last TD on or before ann_date): {len(esop)}")

# (10) known_date < 2023-10-01
mask_cut3 = dd_D[t_idx_h3] < np.datetime64('2023-10-01', 'D')
esop      = esop[mask_cut3].copy()
t_idx_h3  = t_idx_h3[mask_cut3]
print(f"[10] known_date < 2023-10-01: {len(esop)}")

# (11) 价格条件：不复权收盘 / avg_price ∈ [0.85, 1.05]
ci_h3    = esop['code'].map(cidx).fillna(-1).astype(int).values
valid_ci = ci_h3 >= 0
ci_safe3 = np.where(valid_ci, ci_h3, 0)
ti_safe3 = np.where(valid_ci & (t_idx_h3 >= 0), t_idx_h3, 0)
cl_kn    = np.where(valid_ci & (t_idx_h3 >= 0), cl[ti_safe3, ci_safe3], np.nan)
ap_arr   = esop['avg_price'].values.astype(float)
ratio    = cl_kn / ap_arr
price_ok = (~np.isnan(ratio)) & (ratio >= 0.85) & (ratio <= 1.05)

esop_h3  = esop[price_ok].copy()
t_idx_h3 = t_idx_h3[price_ok]
ci_h3    = ci_h3[price_ok]
print(f"[11] 价格比 [0.85, 1.05]: {len(esop_h3)}")

# ── 年份分布 & 进池检查 ───────────────────────────────────────────────────────
h3_ev = pd.DataFrame({
    'code': esop_h3['code'].values,
    'known': esop_h3['ann_date'].values,
    't_idx': t_idx_h3,
    'c_idx': ci_h3,
})
h3_ev['year'] = pd.to_datetime(h3_ev['known']).dt.year
print(f"\nH3 探索区事件数 (known_date < 2023-10-01): {len(h3_ev)}")
print(f"H3 年份分布: {h3_ev['year'].value_counts().sort_index().to_dict()}")

n_total_h3 = len(h3_ev)
in_elig_h3 = elig[h3_ev['t_idx'].values, h3_ev['c_idx'].values]
n_elig_h3  = in_elig_h3.sum()
h3_pool    = h3_ev[in_elig_h3].copy()
e_arr_h3   = h3_pool['t_idx'].values + 1
ok_e_h3    = e_arr_h3 < T
h3_pool2   = h3_pool.iloc[np.where(ok_e_h3)[0]].copy()
e2_h3      = e_arr_h3[ok_e_h3]
n_buyable_h3 = buyable[e2_h3, h3_pool2['c_idx'].values].sum()
print(f"H3 各状态: total={n_total_h3} → in_pool(elig)={n_elig_h3} "
      f"→ t+1 valid={len(h3_pool2)} → buyable={n_buyable_h3}")


# ══════════════════════════════════════════════════════════════════════════════
# run() 模式：计算 ex_net 均值、NW t（count 模式不执行）
# ══════════════════════════════════════════════════════════════════════════════

def _exit_index(H, max_ext=20):
    """每个入场日 i（所有股票）的出场日索引，同 R16 约定：持有 H 个交易日，最多顺延 max_ext 天。"""
    ex = np.full((T, N), -1, int)
    for k in range(max_ext + 1):
        for i in range(T):
            j = i + H + k
            if j >= T:
                break
            m = (ex[i] < 0) & sellable[j]
            ex[i][m] = j
    return ex


def run_events(events_df, H, name, force_exit=False, elig_mat=None, ex_mat=None):
    """
    计算探索区事件的超额净收益及 NW t 统计量。

    参数：
        events_df: DataFrame，列 'code' 和 'known'（已知日，datetime-like）
        H: 持有交易日数
        name: 打印标签
        force_exit: True → 若 H+20 内无法卖出，在第 H+21 天按开盘价（停牌则最近收盘）强制卖出
        elig_mat: 覆盖默认 elig 矩阵（用于流通市值含边界版）
        ex_mat: 预计算的 exit index，省去重复计算

    主读数：
        ex_net = 事件扣成本净收益 − 对照毛收益
        NW t：信号日平均序列（逐 t 均值），Newey-West 滞后 = H

    对照：同信号日、同「流通市值五分位 × 20 日涨幅五分位」全部合格股票，
          同样持有的平均毛收益（不扣成本）。
    """
    print(f"\n── run: {name} (H={H}, force={force_exit}, "
          f"pool={'incl' if elig_mat is not None else 'strict'}) "
          f"─────────────────────────────────────────────────")
    _elig = elig_mat if elig_mat is not None else elig
    ex = ex_mat if ex_mat is not None else _exit_index(H)

    # 全截面毛收益（入场 e=t+1，出场 ex[e]）—— 只计标准出口（H+20 以内 + ≤ CUT）
    exd = np.where(ex >= 0, dd[np.clip(ex, 0, T - 1)], np.datetime64('2100-01-01'))
    valid_exit = (ex >= 0) & (exd <= CUT)
    gross_all = np.where(valid_exit,
                         oa[np.clip(ex, 0, T - 1), np.arange(N)[None, :]] / oa - 1,
                         np.nan)

    # 强制出口用价格矩阵（只在 force_exit=True 时构建）
    if force_exit:
        _ca_ff = pd.DataFrame(ca).ffill(axis=0).values      # 最近复权收盘，向前填充
        _fp_mat = np.where(~np.isnan(oa), oa, _ca_ff)       # 有开盘用开盘，否则用最近收盘

    # 事件表
    ev = events_df[['code', 'known']].copy()
    ev['t'] = np.searchsorted(dates,
                              pd.to_datetime(ev['known']).values.astype('datetime64[ns]'),
                              side='right') - 1
    ev = ev[ev['t'] >= 0].copy()
    ev['c'] = ev['code'].map(cidx)
    ev = ev.dropna(subset=['c'])
    ev['c'] = ev['c'].astype(int)
    n0 = len(ev)

    # 过股票池（使用指定的 elig 矩阵）
    in_elig = _elig[ev['t'].values, ev['c'].values]
    ev = ev[in_elig].copy()
    n1 = len(ev)
    t_ = ev['t'].values
    c_ = ev['c'].values
    e_ = t_ + 1
    ok = e_ < T
    t_, c_, e_ = t_[ok], c_[ok], e_[ok]

    n_unbuy = (~buyable[e_, c_]).sum()
    gg = gross_all[e_, c_].copy()

    # 强制出口：H+20 以内无出口时，在 H+21 天强制卖出
    if force_exit:
        _no_exit = np.isnan(gg)
        for _k in np.where(_no_exit)[0]:
            _ek = int(e_[_k])
            _ck = int(c_[_k])
            _fj = _ek + H + 21
            if (_fj < T and dd[_fj] <= CUT
                    and not np.isnan(oa[_ek, _ck])
                    and not np.isnan(_fp_mat[_fj, _ck])):
                gg[_k] = _fp_mat[_fj, _ck] / oa[_ek, _ck] - 1

    # 对照：同信号日、同格（市值五分位 × 20 日涨幅五分位）所有合格股票的次日毛收益均值
    ret20 = np.full((T, N), np.nan)
    ret20[20:] = ca[20:] / ca[:-20] - 1
    cache = {}
    for tt in np.unique(t_):
        if tt + 1 >= T:
            continue
        m = np.where(_elig[tt] & ~np.isnan(ret20[tt]))[0]
        if len(m) < 50:
            continue
        a = pd.qcut(pd.Series(mc[tt, m]).rank(method='first'), 5, labels=False).values
        b = pd.qcut(pd.Series(ret20[tt, m]).rank(method='first'), 5, labels=False).values
        cell = a * 5 + b
        r = gross_all[tt + 1, m]
        s = pd.DataFrame({'cell': cell, 'r': r}).dropna() \
              .groupby('cell').r.agg(['mean', 'count'])
        s.loc[s['count'] < 5, 'mean'] = np.nan
        cache[tt] = (dict(zip(m, cell)), s['mean'].to_dict())

    ctrl = np.full(len(t_), np.nan)
    for k, (tt, cc) in enumerate(zip(t_, c_)):
        if tt in cache and cc in cache[tt][0]:
            ctrl[k] = cache[tt][1].get(cache[tt][0][cc], np.nan)

    # 成本：佣金 + 过户费 + 印花税 + 滑点（双边）
    # force_exit=True 时：已强制出口的事件用 H+21 天，否则用标准出口或 0（会被 dropna 过滤）
    if force_exit:
        _force_j = e_ + H + 21
        _sdc_raw = np.where(ex[e_, c_] >= 0, ex[e_, c_], _force_j)
        sdc = np.clip(_sdc_raw, 0, T - 1)
    else:
        sdc = np.clip(ex[e_, c_], 0, T - 1)
    fb = COMM + TRANS + stb[e_]      + slp[e_, c_]      # 买入单边
    fs = COMM + TRANS + sts[sdc]     + slp[sdc, c_]     # 卖出单边
    net = (1 + gg) * (1 - fb) * (1 - fs) - 1

    df = pd.DataFrame({'t': t_, 'g': gg, 'net': net, 'ctrl': ctrl}).dropna()
    df['ex_net'] = df['net'] - df['ctrl']

    # Newey-West t 统计量（信号日平均序列，lag = H）
    s = df.groupby('t')['ex_net'].mean().sort_index().values
    n_sig = len(s)
    x = s - s.mean()
    v = (x * x).sum() / n_sig
    for lag in range(1, H + 1):
        if lag >= n_sig:
            break
        v += 2 * (1 - lag / (H + 1)) * (x[lag:] * x[:-lag]).sum() / n_sig
    nw_t = s.mean() / np.sqrt(v / n_sig) if v > 0 else np.nan

    unbuy_ratio = n_unbuy / max(len(t_), 1)
    print(f"{name}: raw={n0} elig={n1} n_ok={len(df)} "
          f"unbuy={n_unbuy}({unbuy_ratio:.1%})")
    print(f"  ex_net_mean={df['ex_net'].mean():+.4%}  NW_t={nw_t:.2f}")
    return df


if MODE == 'run':
    # ── H1：四组口径（A/B 出口 × 严格/含边界市值）────────────────────────────────
    h1_run_ev = pd.DataFrame({
        'code':  grp_h1['code'].values,
        'known': grp_h1['ann_date'].values,
    })
    print("\n预计算 H1 exit index (H=20)...", flush=True)
    _ex_h1 = _exit_index(20)
    # A. 丢弃口径 + 严格 mc > q30
    run_events(h1_run_ev, 20, 'H1_A_strict',
               force_exit=False, elig_mat=None,  ex_mat=_ex_h1)
    # B. 强制卖出口径 + 严格 mc > q30
    run_events(h1_run_ev, 20, 'H1_B_strict',
               force_exit=True,  elig_mat=None,  ex_mat=_ex_h1)
    # A_incl. 丢弃口径 + 含边界 mc >= q30
    run_events(h1_run_ev, 20, 'H1_A_incl',
               force_exit=False, elig_mat=elig_incl, ex_mat=_ex_h1)
    # B_incl. 强制卖出口径 + 含边界 mc >= q30
    run_events(h1_run_ev, 20, 'H1_B_incl',
               force_exit=True,  elig_mat=elig_incl, ex_mat=_ex_h1)

    # ── H2 ──────────────────────────────────────────────────────────────────────
    h2_run_ev = pd.DataFrame({
        'code':  seo_h2['code'].values,
        'known': known_d_h2.astype('datetime64[ns]'),
    })
    run_events(h2_run_ev, 55, 'H2')

    # ── H3 ──────────────────────────────────────────────────────────────────────
    h3_run_ev = pd.DataFrame({
        'code':  esop_h3['code'].values,
        'known': esop_h3['ann_date'].values,
    })
    run_events(h3_run_ev, 60, 'H3')

print("\nDone.")
