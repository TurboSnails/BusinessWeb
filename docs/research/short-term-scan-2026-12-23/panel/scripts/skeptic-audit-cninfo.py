"""随机抽 30 笔财报信号，到巨潮核对：定期报告的公告日与时间、之前 80 天有没有业绩预告 / 快报、之后 400 天有没有更正版。只查公告标题。结果缓存在 /tmp/aud。"""
import datetime, json, time, requests, numpy as np, pandas as pd
from pathlib import Path
e = pd.read_pickle("/tmp/aud/earn2.pkl"); s = e.sample(30, random_state=20261223).sort_values("ann")
H = {"User-Agent": "Mozilla/5.0", "X-Requested-With": "XMLHttpRequest"}
C = Path("/tmp/aud/cninfo.json"); cache = json.loads(C.read_text()) if C.exists() else {}
org = {x["code"]: x["orgId"] for x in requests.get("http://www.cninfo.com.cn/new/data/szse_stock.json", timeout=20, headers=H).json()["stockList"]}
CAT = "category_ndbg_szsh;category_bndbg_szsh;category_yjdbg_szsh;category_sjdbg_szsh;category_yjygjxz_szsh"
rows = []
for r in s.itertuples():
    k = f"{r.code}-{r.ann.date()}"
    if k not in cache:
        a, b = r.ann - pd.Timedelta(days=80), min(r.ann + pd.Timedelta(days=400), pd.Timestamp("2023-10-31")); out = []
        for pg in (1, 2):
            d = requests.post("http://www.cninfo.com.cn/new/hisAnnouncement/query", timeout=30, headers=H, data=dict(pageNum=pg, pageSize=30, column="sse" if r.code[0] == "6" else "szse", plate="sh" if r.code[0] == "6" else "sz", tabName="fulltext", stock=f"{r.code},{org.get(r.code, '')}", searchkey="", secid="", category=CAT, trade="", seDate=f"{a.date()}~{b.date()}", sortName="", sortType="", isHLtitle="false")).json()
            out += [(x["announcementTime"], x["announcementTitle"]) for x in d["announcements"] or []]; time.sleep(.7)
            if not d.get("hasMore"): break
        cache[k] = out; C.write_text(json.dumps(cache, ensure_ascii=False))
    x = [(datetime.datetime.fromtimestamp(t / 1000), n) for t, n in cache[k]]
    q, y = r.rp.quarter, r.rp.year; key = {1: "一季", 2: "半年", 3: "三季", 4: "年度报告"}[q]
    pre_w = ("预告", "快报", "预增", "预盈", "扭亏", "业绩修正", "预计", "业绩提示")
    rep = [(t, n) for t, n in x if key in n and str(y) in n.replace("二○", "20").replace("○", "0") and not any(w in n for w in pre_w)]
    if q == 4: rep = [z for z in rep if "半年" not in z[1]]
    first = min(rep)[0] if rep else None
    pre = sorted((t, n) for t, n in x if any(w in n for w in pre_w) and pd.Timestamp(t).normalize() < r.ann)
    same = [n for t, n in x if any(w in n for w in pre_w) and pd.Timestamp(t).normalize() == r.ann]
    fix = [(t.date().isoformat(), n) for t, n in rep if any(w in n for w in ("更新", "更正", "修订", "补充", "更改")) and pd.Timestamp(t).normalize() > r.ann]
    rows.append((r.code, r.rp.date(), r.ann.date(), first, None if first is None else (pd.Timestamp(first).normalize() - r.ann).days, len(pre), pre[-1][0].date() if pre else "", pre[-1][1][:24] if pre else "", len(same), fix[:1], round(r.gap * 100, 1)))
z = pd.DataFrame(rows, columns=["code", "期", "库内公告日", "巨潮首次", "差天", "此前预告数", "最近预告日", "标题", "当天另有预告", "后来更正", "跳空%"])
pd.set_option("display.width", 250, "display.max_columns", 20, "display.max_colwidth", 60); print(z.to_string(index=False))
print("能对上", z["差天"].notna().sum(), "同日", (z["差天"] == 0).sum(), "此前已有预告/快报", (z["此前预告数"] > 0).sum(), "有更正版", z["后来更正"].map(len).gt(0).sum())
print("时间点分布", pd.Series([t.strftime("%H:%M") if t is not None and not pd.isna(t) else "-" for t in z["巨潮首次"]]).value_counts().to_dict())
