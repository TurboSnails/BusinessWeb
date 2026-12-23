"""(1) 巨潮下修提议公告逐年条数（每年 1 次请求，只读总数）；(2) 随机 24 只 2022 年末在市转债的日成交额分布（新浪，截到 2023-10-31）。不算收益。"""
import gzip, json, random, time
import numpy as np, pandas as pd, requests, akshare as ak

for key in ("提议向下修正", "董事会提议向下修正"):
    out = {}
    for y in range(2018, 2024):
        r = requests.post("http://www.cninfo.com.cn/new/hisAnnouncement/query", timeout=30,
                          data=dict(pageNum=1, pageSize=30, column="szse", tabName="fulltext", searchkey=key,
                                    seDate=f"{y}-01-01~{y}-{'10-31' if y == 2023 else '12-31'}"),
                          headers={"User-Agent": "Mozilla/5.0", "X-Requested-With": "XMLHttpRequest"})
        out[y] = r.json().get("totalAnnouncement")
        time.sleep(3)
    print(key, out, "合计", sum(out.values()), flush=True)

s = json.load(gzip.open("docs/research/cbond-double-low-2026-11-30/inputs.json.gz"))
live = [r for r in s["cb_list"] if r["LISTING_DATE"] and r["LISTING_DATE"][:10] <= "2022-12-30"
        and (not r["DELIST_DATE"] or r["DELIST_DATE"][:10] > "2022-12-30")]
random.seed(20261223)
med = []
for r in random.sample(live, 24):
    c = r["SECURITY_CODE"]
    pre = ("sh" if c.startswith("11") else "sz") + c
    try:
        x = ak.bond_cb_daily_sina(symbol=pre)
        x = x[(x.date.astype(str) >= "2022-01-01") & (x.date.astype(str) < "2023-11-01")]
        med.append(float(np.median(x.volume * x.close)))
    except Exception as e:
        print(pre, type(e).__name__)
    time.sleep(1)
print("在市(2022末)", len(live), "样本", len(med), "日成交额中位数(元,按张) 分位10/25/50/75/90:",
      [f"{v/1e6:.1f}百万" for v in np.percentile(med, [10, 25, 50, 75, 90])])
