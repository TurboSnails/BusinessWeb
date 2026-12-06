"""用法（research-py 目录）：PYTHONPATH=$(pwd) uv run python ../docs/research/factorlab-confirm-2026Q4/cn_warm_cache.py
与 `cn_update --until 2026-12-01 --resume` 同时跑，只预热 cn_update 的下载缓存（与主进程相同的缓存文件名），不写 prices.parquet。从名单末尾往前，6 线程。"""
import sys
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from factorlab import store
from factorlab.sources import cn_update as U, http

UNTIL = "2026-12-01"
http.set_rate(6)
prices = store.read_prices("cn", raw=True)
sec = store.read_securities("cn")
listed, _ = U.codes_to_update(sec, prices, None)
lasts = U.last_trade_dates(prices)
del prices
cache_dir = f"{U.UPDATE_SUBDIR}/checkpoints/{UNTIL}"
c = http.client("cn")
todo = []
for code in reversed(listed):
    start = U.overlap_start(pd.Timestamp(lasts[code])).strftime("%Y-%m-%d")
    p1 = c.cache_path("", None, cache_file=f"{cache_dir}/fqt0/{code}-{start}.json")
    p2 = c.cache_path("", None, cache_file=f"{cache_dir}/sina_hfq/{code}.js")
    if not (p1.exists() and p2.exists()):
        todo.append((code, start))
print("todo", len(todo), flush=True)
done = 0
def work(cs):
    code, start = cs
    for f in (lambda: U.fetch_tencent_range(code, start, UNTIL, "cn", False, cache_dir=cache_dir),
              lambda: U.fetch_sina_factor_update(code, "cn", False, cache_dir=cache_dir)):
        for _ in range(3):
            try:
                f(); break
            except Exception as e:  # noqa: BLE001
                err = e
        else:
            print("fail", code, err, flush=True)
    return code
with ThreadPoolExecutor(6) as ex:
    for i, _ in enumerate(ex.map(work, todo), 1):
        if i % 200 == 0:
            print("warm", i, "/", len(todo), http.stats(), flush=True)
print("done", http.stats(), flush=True)
