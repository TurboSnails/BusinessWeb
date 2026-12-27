"""No prices. Narrow English title filters, apply the previous trading cutoff."""

import gzip
import html
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
POS = "POSITIVE PROFIT ALERT"
NEG = "PROFIT WARNING"
EXCLUDE = re.compile(
    r"SUBSIDIAR|ASSOCIATE|JOINT VENTURE|CONTROLLED|CLARIFIC|CORRIG|AMEND|REVIS|SUPPLEMENT|UPDATE|UPDATED|FURTHER|RESUMPTION|SUSPENSION|HALT|DELAY|POSTPON|CORRECT|CHANGE IN|BOARD MEETING|REPLACEMENT|WITHDRAW|UNUSUAL|INSIDE INFORMATION ON THE|CANCELLATION|TERMINAT|EXTENSION OF TIME|RESULTS ANNOUNCEMENT|ANNUAL RESULTS|INTERIM RESULTS|QUARTERLY RESULTS|ADDITIONAL|PROFIT WARNING AND PROFIT ALERT"
)


def classify(title):
    s = " ".join(html.unescape(title).upper().split())
    if EXCLUDE.search(s):
        return None
    if POS in s and NEG not in s:
        return "P"
    if NEG in s and not re.search("POSITIVE|FAVOURABLE|FAVORABLE|PROFIT ALERT", s):
        return "W"
    return None


def source():
    blocks = json.loads(gzip.decompress((HERE / "alerts.json.gz").read_bytes()))
    assert len(blocks) == 30
    docs = {}
    counts = Counter()
    for b in blocks:
        assert len(b["rows"]) == b["n"]
        counts[b["key"]] += b["n"]
        for stamp, codes, news, path, title in b["rows"]:
            rec = [stamp, codes, path, title]
            assert docs.setdefault(str(news), rec) == rec
    rows = []
    for news, (stamp, codes, path, title) in docs.items():
        for code in sorted(set(codes)):
            rows.append((code, news, pd.Timestamp(stamp), path, title, classify(title)))
    df = pd.DataFrame(rows, columns=["code", "news", "time", "path", "title", "kind"])
    return df.sort_values(["time", "code", "news"]).reset_index(drop=True), {
        "queries": counts,
        "unique": len(docs),
        "codeRows": len(df),
    }


def mark(raw, days, release):
    omit = defaultdict(set)
    rows = []
    for r in raw.itertuples():
        t, mid = release(days, r.time)
        if t >= len(days):
            continue
        omit[t].add(r.code)
        if mid:
            omit[t - 1].add(r.code)
        if not mid and r.kind is not None:
            rows.append({**r._asdict(), "t": t, "day": days[t]})
    z = pd.DataFrame(rows).drop(columns="Index")
    return z, omit


def previous(raw, filings):
    alerts = defaultdict(list)
    for r in raw.itertuples():
        if r.kind:
            alerts[r.code].append(r)
    result = []
    for r in filings.itertuples():
        recent = [
            a
            for a in alerts[r.code]
            if pd.Timedelta(0) < r.time - a.time <= pd.Timedelta(days=120)
        ]
        last = max(recent, key=lambda v: (v.time, v.news)) if recent else None
        result.append(
            {
                "code": r.code,
                "day": r.day,
                "news": r.news,
                "time": r.time,
                "nAlerts": len(recent),
                "positive": sum(a.kind == "P" for a in recent),
                "warnings": sum(a.kind == "W" for a in recent),
                "lastNews": last.news if last else None,
                "lastTime": last.time if last else None,
                "lastKind": last.kind if last else None,
            }
        )
    return pd.DataFrame(result)
