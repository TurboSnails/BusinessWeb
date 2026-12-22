import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""因子库 -> 宽表 npz（/private/tmp）。逐 row group 读、只读需要的列、按截止日截断（锁箱段不进内存）。用法：s7_load.py cn|hk"""
from lib import *
import pyarrow.parquet as pq, pyarrow.compute as pc, pyarrow as pa, datetime
FD = ROOT + 'research-py/factor-data/'
def main(mk):
    cut_ = {'cn': datetime.datetime(2023, 10, 31), 'hk': datetime.datetime(2023, 9, 30)}[mk]; beg = {'cn': datetime.datetime(2003, 12, 1), 'hk': datetime.datetime(2005, 6, 1)}[mk]
    F = ['open_adj', 'close_adj', 'close', 'amount', 'turnover', 'mcap_float', 'mcap_total', 'adj_factor']; Bc = ['limit_up_oneword', 'limit_down_oneword'] if mk == 'cn' else []
    f = pq.ParquetFile(FD + mk + '/prices.parquet'); codes = sorted(set(pd.read_parquet(FD + mk + '/securities.parquet', columns=['code']).code)); ci = pd.Index(codes)
    # 交易日历：先扫日期
    ds = set()
    for g in range(f.num_row_groups):
        d = f.read_row_group(g, columns=['date'])['date']; d = d.filter(pc.and_(pc.less_equal(d, pa.scalar(cut_, d.type)), pc.greater_equal(d, pa.scalar(beg, d.type)))); ds |= set(pc.unique(d).to_pylist())
    days = pd.DatetimeIndex(sorted(ds)); T, N = len(days), len(codes); print(mk, T, N, days[0], days[-1])
    M = {c: np.full((T, N), np.nan, np.float32) for c in F}; M.update({c: np.zeros((T, N), bool) for c in Bc})
    for g in range(f.num_row_groups):
        t = f.read_row_group(g, columns=['date', 'code'] + F + Bc); m = pc.and_(pc.less_equal(t['date'], pa.scalar(cut_, t['date'].type)), pc.greater_equal(t['date'], pa.scalar(beg, t['date'].type))); t = t.filter(m)
        if not len(t): continue
        i = days.get_indexer(pd.DatetimeIndex(t['date'].to_numpy())); j = ci.get_indexer(t['code'].to_pandas()); k = j >= 0
        for c in F: M[c][i[k], j[k]] = t[c].to_numpy()[k]
        for c in Bc: M[c][i[k], j[k]] = t[c].fill_null(False).to_numpy(zero_copy_only=False)[k]
        del t
    np.savez('/private/tmp/bwrb/alt/%s_px.npz' % mk, days=days.values, codes=np.array(codes), **M); print({c: int(np.isfinite(M[c]).sum()) for c in F})
main(sys.argv[1])
