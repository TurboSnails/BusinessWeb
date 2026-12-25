"""Use the same issuer-date index archive wherever available. Never fetch quotes here."""

import csv
import gzip
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from calendar192 import GAP, HERE, SECOND, json, pd, write

# isort: split
from match183 import match
from notices183 import batch


def append(idx, records):
    for b in records:
        for doc in b["docs"]:
            for code in doc[0]:
                key = (code, doc[2])
                if doc[1] in idx[key]:
                    assert idx[key][doc[1]][1:] == doc[1:]
                idx[key][doc[1]] = doc


def fetch(rows):
    groups = defaultdict(list)
    for r in rows:
        d = r["announce_date"]
        groups[(d[:4], (int(d[5:7]) - 1) // 3)].append(r)
    todo = [v[i : i + 30] for v in groups.values() for i in range(0, len(v), 30)]
    print("missing", len(rows), "batches", len(todo), flush=True)
    with ThreadPoolExecutor(2) as pool:
        data = list(pool.map(batch, todo))
    (HERE / "notices.json.gz").write_bytes(
        gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0)
    )


def main():
    with (HERE / "reports.csv").open() as f:
        rows = list(csv.DictReader(f))
    idx = defaultdict(dict)
    for folder in (GAP, SECOND):
        append(idx, json.loads(gzip.decompress((folder / "notices.json.gz").read_bytes())))
    pending = [r for r in rows if (r["code"], r["announce_date"]) not in idx]
    if not (HERE / "notices.json.gz").exists():
        fetch(pending)
    append(idx, json.loads(gzip.decompress((HERE / "notices.json.gz").read_bytes())))
    timed = pd.DataFrame([r | match(r, idx[r["code"], r["announce_date"]].values()) for r in rows])
    timed["eligible"] = timed.record.isin(["early", "between"])
    timed.to_csv(HERE / "timing.csv", index=False)
    z = (
        timed.groupby(["code", "day", "buy", "t", "j"], as_index=False)
        .eligible.any()
        .sort_values(["day", "code"])
    )
    assert len(z) == len(timed.drop_duplicates(["code", "day"]))
    z.to_csv(HERE / "roster.csv", index=False)
    audit = {
        "reports": len(rows),
        "reused": len(rows) - len(pending),
        "times": timed.record.value_counts().to_dict(),
        "unique": len(z),
        "eligible": int(z.eligible.sum()),
        "days": z[z.eligible].day.nunique(),
    }
    write("audit.json", audit)
    print(audit)


if __name__ == "__main__":
    main()
