"""L-087 跌停潮半仓（L-108 execution-audit A3 的 S1 分支）：调用原 run.py 的 pos_engine 导出逐日执行轨迹（只读）。
run.py 写文件只在 main()，import 不触发（已核对 git status docs 无变化）。
S1 = R_PX（510300 场内价收益）+ realF（现实成本 + 成交可行性）+ 规模 1e6；窗口 2012-07-02 至 2023-10-31。
pos_engine 只返回日收益和建仓后净值，不返回逐日实际仓位：这里按它的循环原样复写一遍求出每日 cur、成本与是否延期，
并断言复写出的日收益与原函数逐位相同（np.array_equal），再导出。
用法（仓库根目录）：research-py/.venv/bin/python -I scripts/strategy-kline/py/l087_export.py  → stdout JSON
"""
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('l108run', ROOT / 'docs/research/execution-audit-cn-2026-11-30/run.py')
M = importlib.util.module_from_spec(spec)
spec.loader.exec_module(M)

END_D = '2023-10-31'
SIZE = 1e6  # SIZES['A3'][0]
end_i = M.IDX[END_D]
lo = M.i_w0
log = []
r, first = M.pos_engine(M.E_A3, M.R_PX, M.CASH_15, 'realF', SIZE, end_i, log)
rc, firstc = M.pos_engine(np.ones(M.N), M.R_PX, M.CASH_15, 'realF', SIZE, end_i)
s1 = M.seg_stats(r, first, M.W0, END_D, end_i)
ctrl = M.seg_stats(rc, firstc, M.W0, END_D, end_i)


def replay(e_target, R, cash, log_out):
    """pos_engine（mode=realF）逐行复写：返回逐收益日 {cur, cost, deferred, tradeDay}"""
    nav = 1.0
    cur = e_target[lo - 1]
    k = M.E300.idx[M.CAL[lo - 1]]
    build = 0.0
    if cur > 0:
        build = cur * M.E300.cost(k, cur * SIZE, 'close', False)
        nav *= 1 - build
    first_nav = nav
    pend_since = None
    rows = []
    rr_all = np.zeros(end_i - lo + 1)
    for s in range(lo, end_i + 1):
        tgt = e_target[s]
        k = M.E300.idx[M.CAL[s - 1]]
        cst = 0.0
        new = cur
        blocked = False
        traded = False
        if tgt != cur:
            if pend_since is None:
                pend_since = s - 1
            side = 'buy' if tgt > cur else 'sell'
            if not M.E300.can(k, side):
                new = cur
                blocked = True
            else:
                dlt = abs(tgt - cur)
                cst = dlt * M.E300.cost(k, dlt * SIZE * nav, 'close', False)
                log_out.append([M.CAL[s - 1], side, cst / dlt, s - 1 - pend_since])
                new = tgt
                pend_since = None
                traded = True
        else:
            pend_since = None
        rr = new * R[s] + (1 - new) * cash[s] - cst
        rr_all[s - lo] = rr
        nav *= 1 + rr
        cur = new
        rows.append({'day': M.CAL[s], 'cur': float(new), 'cost': float(cst), 'blocked': blocked, 'traded': traded})
    return rows, rr_all, first_nav, build


log2 = []
rows, rr, first2, build = replay(M.E_A3, M.R_PX, M.CASH_15, log2)
assert np.array_equal(rr, r), '复写的 S1 日收益与 pos_engine 不同'
assert first2 == first and log2 == log, '复写的起点净值或成交日志与 pos_engine 不同'

ld = {r_[0]: r_[1] for r_ in M.RAW['ld']['rows']}
trig = [M.CAL[i] for i in np.where(M.TRIG)[0] if M.CAL[lo - 1] <= M.CAL[i] <= END_D]
win = list(range(lo - 1, end_i + 1))
bars = []
for i in win:
    d = M.CAL[i]
    j = M.E300.idx[d]
    e = M.E300
    bars.append({'date': d, 'rawO': float(e.o[j]), 'rawH': float(e.h[j]), 'rawL': float(e.l[j]), 'rawC': float(e.c[j]), 'vol': float(e.v[j]),
                 'po': float(e.Po[j]), 'ph': float(e.Ph[j]), 'pl': float(e.Pl[j]), 'pc': float(e.Pc[j]), 'lockDn': bool(e.lock_dn[j])})

out = {
    'end': END_D, 'window': [M.W0, END_D], 'baseDay': M.CAL[lo - 1], 'size': SIZE, 'first': float(first), 'firstControl': float(firstc),
    'buildCost': float(build),
    'days': [M.CAL[i] for i in win],
    'target': [float(M.E_A3[i]) for i in win],
    'rows': rows,
    'r': [float(x) for x in r], 'rControl': [float(x) for x in rc],
    'rPx': [None if np.isnan(M.R_PX[i]) else float(M.R_PX[i]) for i in win],  # 基期（起点前一日）没有收益
    'rIdx': [None if np.isnan(M.R_IDX[i]) else float(M.R_IDX[i]) for i in win],
    'cash': float(M.CASH_15[lo]),
    'log': log,
    'stats': {'S1': s1, 'control': ctrl},
    'ld': {M.CAL[i]: (None if ld.get(M.CAL[i]) is None else float(ld[M.CAL[i]])) for i in win},
    'ldSource': 'docs/research/divergent-cn-timing-2026-11-30/ld-series.json',
    'triggers': trig,
    'bars510300': bars,
    'sha': {'own': M.SHA[M.FILES['own'][0]], 'ld': M.SHA[M.FILES['ld'][0]]},
}
json.dump(out, sys.stdout, ensure_ascii=False, allow_nan=False)
