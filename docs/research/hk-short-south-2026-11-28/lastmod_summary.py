"""汇总 743 个 SFC CSV 的 HTTP Last-Modified（REVIEW-2 建议 2）。只看服务器时间戳，不等于内容修订。
用法：python3 -I lastmod_summary.py <raw 目录> → 打印 JSON，并把明细复制到 data-raw/hk-short-south/sfc-last-modified.tsv"""
import sys, os, json, collections, datetime as dt, email.utils, shutil
raw = sys.argv[1]
rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(raw, "sfc-last-modified.tsv")) if l.startswith("Short_")]
by = collections.defaultdict(lambda: collections.Counter()); clusters = collections.Counter(); missing = []
for f, lm, _ in rows:
    ref = dt.date(int(f[-12:-8]), int(f[-8:-6]), int(f[-6:-4]))
    if not lm: missing.append(f); continue
    t = email.utils.parsedate_to_datetime(lm)
    pub = ref + dt.timedelta(days=7)
    late = (t.date() - pub).days
    y = str(ref.year)
    by[y]["files"] += 1
    by[y]["within_7d_of_pub"] += late <= 7
    by[y]["later_than_pub_plus_7d"] += late > 7
    if late > 7: clusters[t.date().isoformat()] += 1
out = {"files": len(rows), "missing_last_modified": len(missing),
       "by_reference_year": {y: dict(c) for y, c in sorted(by.items())},
       "top_reupload_dates": clusters.most_common(8)}
dst = os.path.join(os.path.dirname(os.path.abspath(raw)), "sfc-last-modified.tsv")
shutil.copyfile(os.path.join(raw, "sfc-last-modified.tsv"), dst)
print(json.dumps(out, ensure_ascii=False, indent=1))
