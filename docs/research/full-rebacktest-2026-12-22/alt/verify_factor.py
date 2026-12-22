import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""因子组合核对：每市场两个换仓日，从 parquet 原始行独立重算个股成分与组合当月毛收益。先运行 s7_factor.py 时用 DUMP=1 导出名单。"""
from lib import *
import pyarrow.parquet as pq
FD = ROOT + 'research-py/factor-data/'; out = ['', '# 因子组合核对（verify_factor.py）', '']; good = []
for mk in ('cn', 'hk'):
    Dm = json.load(open(OUT + f's7_dump_{mk}.json')); nav = pd.read_csv(HERE + 'series/' + {'cn': 'L-043_cn_multi4-ew.csv', 'hk': 'L-045_hk_vqs52-ew.csv'}[mk]).set_index('date')
    for t, x in Dm.items():
        c0 = x['names'][0]; f = pq.read_table(FD + mk + '/fin_pit.parquet', filters=[('code', '==', c0), ('item', '==', 'net_income_parent'), ('avail_date', '<=', pd.Timestamp(t))]).to_pandas().sort_values(['report_period', 'avail_date', 'version'])
        if mk == 'cn':
            y = f[f.report_period.dt.is_quarter_end].groupby('report_period').value.last(); s = {}
            for d, v in y.items(): p = (d - pd.offsets.QuarterEnd(1)); s[d] = v if d.quarter == 1 else v - y.get(p, np.nan)
            L = max(s); df = [s.get(L - pd.offsets.QuarterEnd(j), np.nan) - s.get(L - pd.offsets.QuarterEnd(j + 4), np.nan) for j in range(8)]
        else:
            Y = f[f.period_months == 12].groupby('report_period').value.last(); H = f[f.period_months == 6].groupby('report_period').value.last(); s = dict(H)
            for d, v in Y.items(): s[d] = v - H.get(d - pd.offsets.MonthEnd(6), np.nan)
            L = max(s); df = [s.get(L - pd.offsets.MonthEnd(6 * j), np.nan) - s.get(L - pd.offsets.MonthEnd(6 * j + 12), np.nan) for j in range(6)]
        hand = df[0] / np.nanstd(df, ddof=1) if np.isfinite(df).sum() >= 4 else np.nan; code = x['sue0'] if x['sue0'] is not None else np.nan; same = (abs(hand - code) < 1e-6 * max(1, abs(hand))) or (hand != hand and code != code); good.append(same)
        out.append(f'- {mk} 信号日 {t}、成交日 {x["exec"]}：{len(x["names"])} 只；第 1 名 {c0}，最新报告期 {L.date()}，盈余惊喜手算 {hand:.4f} / 代码 {code:.4f}，{"一致" if same else "**不一致**"}')
        pr = pq.read_table(FD + mk + '/prices.parquet', columns=['date', 'code', 'open_adj', 'close_adj'], filters=[('code', 'in', x['bought']), ('date', '>=', pd.Timestamp(x['exec'])), ('date', '<=', pd.Timestamp(x['next_prev']))]).to_pandas().sort_values('date'); g = pr.groupby('code'); r = (g.close_adj.last() / g.open_adj.first()); h = r.reindex(x['bought']).mean(); dd = nav.index
        # 净值：成交日当天含隔夜旧仓，故比较「成交日收盘 -> 下次成交日前一日收盘」
        a = pr[pr.date == pd.Timestamp(x['exec'])].set_index('code'); r1 = (a.close_adj / a.open_adj).reindex(x['bought']); part = h / r1.mean() - 1; nv = nav.strategy[x['next_prev']] / nav.strategy[x['exec']] - 1; same = abs(part - nv) < 3e-3; good.append(same)
        out.append(f'  - 成交日开盘等权买入 {len(x["bought"])} 只，成交日收盘到 {x["next_prev"]} 收盘：手算 {part:.4%}，净值文件 {nv:.4%}（容差 0.3%：净值里还有卖不出的旧仓），{"一致" if same else "**不一致**"}')
out.append(f'\n合计 {len(good)} 项，一致 {sum(good)} 项。'); print('\n'.join(out)); s = open(HERE + 'VERIFY.md').read().split('\n# 因子组合核对')[0].rstrip('\n') + '\n'; open(HERE + 'VERIFY.md', 'w').write(s + '\n'.join(out) + '\n')
