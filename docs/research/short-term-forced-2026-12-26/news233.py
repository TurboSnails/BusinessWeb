"""L233 independent title-only audit. Run from repo root with research-py/.venv/bin/python -B."""

import gzip
import json
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlencode

from source233 import normalize

D = Path(__file__).resolve().parent
CACHE = Path("/tmp/L233/cache")
KEYS = ("被动减持", "强制平仓", "违约处置", "被强制减持")
START, END = "2017-05-27", "2023-08-11"
day = date.fromisoformat
tz = timezone(timedelta(hours=8))
raw = (D / "titles.json.gz").read_bytes()
print("titles sha256", sha256(raw).hexdigest())
batches = json.loads(gzip.decompress(raw))
leaves = {(b["key"], b["start"], b["end"]): b for b in batches}
assert len(leaves) == len(batches)
proofs = []
seen = {}
keys_by_id = defaultdict(list)


def check(key, start, end):
    def load(page):
        query = {
            "pageNum": page,
            "pageSize": 30,
            "column": "szse",
            "tabName": "fulltext",
            "plate": "",
            "stock": "",
            "category": "",
            "trade": "",
            "seDate": f"{start}~{end}",
            "sortName": "",
            "sortType": "",
            "isHLtitle": "true",
            "searchkey": key,
        }
        path = CACHE / (sha256(urlencode(query).encode()).hexdigest() + ".json")
        content = path.read_bytes()
        return sha256(content).hexdigest(), json.loads(content)

    n = load(1)[1]["totalAnnouncement"]
    if n >= 480:
        mid = start + (end - start) // 2
        total = check(key, start, mid) + check(key, mid + timedelta(days=1), end)
        assert total == n
        return n
    b = leaves.pop((key, str(start), str(end)))
    rows = []
    pages = (n + 29) // 30
    assert b["n"] == n and len(b["sha256"]) == pages
    for p in range(1, pages + 1):
        h, obj = load(p)
        assert h == b["sha256"][p - 1]
        proofs.append(h)
        assert obj["totalAnnouncement"] == obj["totalRecordNum"] == n
        assert obj["totalpages"] == n // 30 and obj["hasMore"] == (p < pages)
        assert len(obj["announcements"]) == min(30, n - (p - 1) * 30)
        for x in obj["announcements"]:
            t = datetime.fromtimestamp(x["announcementTime"] / 1000, tz)
            assert start <= t.date() <= end
            r = {
                "id": x["announcementId"],
                "stock": x["secCode"],
                "path": x["adjunctUrl"],
                "stamp": t.isoformat(),
                "title": re.sub(r"</?em>|\s", "", x["announcementTitle"]),
            }
            rows.append(r)
            prev = seen.setdefault(r["id"], r)
            assert prev == r
            keys_by_id[r["id"]].append(key)
    assert rows == b["rows"] and len({r["id"] for r in rows}) == n
    print(key, start, end, pages, n, "literal", sum(key in r["title"] for r in rows))
    return n


if CACHE.is_dir() and any(CACHE.glob("*.json")):
    for k in KEYS:
        print("root", k, check(k, day(START), day(END)))
else:
    print(
        "No temporary cache. Checking archived rows only, skipping response verification."
    )
    for k in KEYS:
        cursor = day(START)
        for b in sorted(
            (x for x in batches if x["key"] == k), key=lambda x: x["start"]
        ):
            assert day(b["start"]) == cursor
            cursor = day(b["end"]) + timedelta(days=1)
            leaves.pop((k, b["start"], b["end"]))
            assert len(b["rows"]) == b["n"] and len(b["sha256"]) == (b["n"] + 29) // 30
            proofs.extend(b["sha256"])
            for r in b["rows"]:
                assert b["start"] <= r["stamp"][:10] <= b["end"]
                prev = seen.setdefault(r["id"], r)
                assert prev == r
                keys_by_id[r["id"]].append(k)
        assert cursor == day(END) + timedelta(days=1)
assert not leaves and len(proofs) == len(set(proofs))
assert all(len(g) == len(set(g)) for g in keys_by_id.values())
print("pages", len(proofs), "raw", sum(b["n"] for b in batches), "unique", len(seen))
print("overlap", Counter(tuple(g) for g in keys_by_id.values()))


def classify(stock, title):
    s = "".join(unicodedata.normalize("NFKC", title).split())
    if not re.fullmatch("(?:60|68|00|30)[0-9]{4}", stock):
        return "market"
    if "公告" not in s or not any(k in s for k in KEYS):
        return "text"
    if any(
        w in s.upper()
        for w in [
            "已取消",
            "更正",
            "补充",
            "修订",
            "核查",
            "意见",
            "回复",
            "更新",
            "作废",
            "撤销",
            "未经",
            "员工持股",
            "短线交易",
            "拍卖",
            "过户",
            "划转",
            "转让",
            "可转债",
            "债券",
            "H股",
            "B股",
            "终止上市",
        ]
    ):
        return "exclude"
    if not any(
        w in s
        for w in [
            "股东",
            "控制人",
            "实控人",
            "一致行动人",
            "董事",
            "监事",
            "高管",
            "高级管理人员",
            "董监高",
            "持股",
        ]
    ):
        return "holder"
    end = re.search(
        r"(?:减持|处置).{0,10}(?:完成|完毕|结束|结果|届满|提前终止)|终止.{0,8}被动减持",
        s,
    )
    risk = re.search(
        r"预披露|可能|拟被|预计|面临|存在.{0,16}风险|将被|或将|被动减持.{0,5}风险的", s
    )
    progress = any(
        w in s
        for w in [
            "进展",
            "过半",
            "累计",
            "达到",
            "超过",
            "已被",
            "遭遇",
            "导致",
            "再次",
            "发生",
            "出现",
            "被动减持达",
        ]
    )
    if risk:
        return "mixed" if end or progress else "warning"
    if end:
        return "finish"
    if not progress and "计划" in s:
        return "warning"
    if not progress and "风险" in s:
        return "mixed"
    if "违约处置" in s and not re.search("减持|平仓|卖出", s):
        return "ambiguous"
    return "active"


tags = []
diff = Counter()
times = Counter()
for r in seen.values():
    dt = datetime.fromisoformat(r["stamp"])
    folder, ds, filename = r["path"].split("/")
    assert folder == "finalpage" and filename.lower() == r["id"] + ".pdf"
    diff[(day(ds) - dt.date()).days] += 1
    times[dt.hour] += 1
    d = max(day(ds), dt.date())
    g = classify(r["stock"], r["title"]) if day(START) <= d <= day(END) else "late"
    expected = normalize(r)
    assert (g, str(d)) == (expected["group"], expected["date"])
    tags.append((g, r["stock"], d, r["id"], r["title"]))
print(
    "path-stamp",
    diff,
    "hours",
    times,
    "midnight",
    sum("T00:00:00" in r["stamp"] for r in seen.values()),
)
print("groups", Counter(t[0] for t in tags))
valid = [r for r in tags if r[0] in ("warning", "active", "finish")]
a = defaultdict(set)
for g, c, d, i, t in valid:
    if g == "active":
        a[c].add(d)
print(
    "valid",
    len(valid),
    "codes",
    len({r[1] for r in valid}),
    "dates",
    min(r[2] for r in valid),
    max(r[2] for r in valid),
)
pairs = Counter((c, d) for _, c, d, _, _ in valid)
print("same-day", Counter(pairs.values()), "A days", sum(map(len, a.values())))
for label in ("warning", "active", "finish", "all"):
    pool = [r for r in valid if label == "all" or r[0] == label]
    history = [r for r in pool if (r[2] - day(START)).days >= 60]
    follow = [r for r in pool if (day(END) - r[2]).days >= 30]

    def ratios(items, lo, hi):
        yes = sum(
            any(lo <= (x - d).days <= hi for x in a[c]) for _, c, d, _, _ in items
        )
        return f"{yes}/{len(items)} ({yes / len(items):.2%})"

    print(
        label,
        len(pool),
        ratios(pool, -60, -1),
        ratios(history, -60, -1),
        ratios(follow, 1, 30),
        "last30",
        len(pool) - len(follow),
        "stocks",
        len({r[1] for r in pool}),
    )
    if label != "all":
        print("keywords", Counter(tuple(k for k in KEYS if k in r[-1]) for r in pool))

print("cross-query IDs", sum(len(g) > 1 for g in keys_by_id.values()))
print("no exact keyword", sum(not any(k in t for k in KEYS) for g, c, d, i, t in tags))
print("after 15:00", sum(r["stamp"][11:19] > "15:00:00" for r in seen.values()))
print(
    "mixed stages on same code/date",
    sum(
        len({g for g, k, w, i, t in valid if k == c and w == d}) > 1
        for c, d in pairs
        if pairs[c, d] > 1
    ),
)
print(
    "identical title/code/date",
    [k for k, v in Counter((c, d, t) for g, c, d, i, t in valid).items() if v > 1],
)
print("first A", min(d for g, c, d, i, t in valid if g == "active"))
for group, pattern in [
    ("warning", "计划期满|计划终止"),
    ("warning", "被动减持.*暨.*可能继续被动减持"),
    ("active", "风险"),
    ("active", "进展.*风险"),
    ("active", "未(?:被动)?减持"),
    ("finish", "未"),
    ("finish", "风险"),
    ("text", "被动集中竞价减持"),
    ("text", "被动）减持"),
]:
    ids = [i for g, c, d, i, t in tags if g == group and re.search(pattern, t)]
    print(group, pattern, len(ids), ids[:6])
print(
    "W due to vehicle name",
    sum(
        g == "warning"
        and re.search("(资管|资产管理|信托)计划", t) is not None
        and classify(c, re.sub("(资管|资产管理|信托)计划", "产品", t)) == "active"
        for g, c, d, i, t in valid
    ),
)
