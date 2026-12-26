"""Regenerate the stripped panel from a pinned external archive and TWSE public reports."""

import gzip
import hashlib
import json
import math
import re
import subprocess
import sys
import time
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent
BASE = "https://www.twse.com.tw/"
RAW = "https://raw.githubusercontent.com/twcs-analysis/tw-stock-collector/a6533b8043d1a5ff61bf5faab6ae9d356c478672/data/raw/"
API = {
    "price": "afterTrading/MI_INDEX?type=ALLBUT0999",
    "institutional": "fund/T86?selectType=ALLBUT0999",
}
FIELDS = {
    "price": "open high low close volume amount",
    "institutional": "foreign_main_net trust_net dealer_net_total total_net",
}
audit = {}
# Missing in the pinned commit, checked against its recursive file list.
MISSING = {
    "price2026-02-25.json",
    "institutional2026-02-23.json",
    "institutional2026-02-25.json",
    "institutional2026-05-27.json",
    "institutional2026-05-29.json",
    "institutional2026-05-28.json",
    "institutional2026-03-06.json",
    "institutional2026-01-29.json",
    "institutional2026-02-26.json",
}


def get(tmp, key, url, optional=False):
    if optional and key in MISSING:
        return None
    f = tmp / key
    if not f.exists():
        time.sleep(3.6 if url.startswith(BASE) else 0.4)
        res = subprocess.run(
            ["curl", "-fsSL", "--compressed", "--retry", "2", "--max-time", "30", url],
            capture_output=True,
            check=False,
        )
        if optional and res.returncode and b"404" in res.stderr:
            return None
        res.check_returncode()
        json.loads(res.stdout)
        f.write_bytes(res.stdout)
        print("downloaded", key, flush=True)
    raw = f.read_bytes()
    audit[key] = {"source": url, "sha256": hashlib.sha256(raw).hexdigest()}
    return json.loads(raw)


def num(x):
    if x is None or str(x).strip() in ("", "--", "---", "----"):
        return 0
    a = float(str(x).replace(",", ""))
    assert math.isfinite(a)
    return int(a) if a.is_integer() else a


def stock(s):
    return bool(re.fullmatch(r"[1-9][0-9]{3}", s))


def external(raw, d, k):
    out = {}
    for row in raw["data"] if raw else []:
        if row.get("type") != "twse" or not stock(row["stock_id"]):
            continue
        code = row["stock_id"]
        assert row["date"] == d and code not in out
        if k == "institutional":
            assert all(row[name] is not None for name in FIELDS[k].split())
        vals = [num(row[name]) for name in FIELDS[k].split()]
        if k == "institutional":
            for name, net in zip(
                ("foreign_main", "trust", "dealer_self", "dealer_hedge"),
                [vals[0], vals[1], row["dealer_self_net"], row["dealer_hedge_net"]],
            ):
                assert min(row[name + "_buy"], row[name + "_sell"]) >= 0
                assert num(row[name + "_buy"]) - num(row[name + "_sell"]) == net
            assert row["dealer_self_net"] + row["dealer_hedge_net"] == vals[2]
            assert sum(vals[:3]) == vals[3]
        out[code] = vals
    return out


def official(raw, d, k):
    assert raw["stat"] == "OK" and raw["date"] == d
    t = (
        raw
        if k == "institutional"
        else next(
            t
            for t in raw["tables"]
            if "開盤價" in t.get("fields", []) and "證券代號" in t["fields"]
        )
    )
    keys = (
        ["開盤價", "最高價", "最低價", "收盤價", "成交股數", "成交金額"]
        if k == "price"
        else [
            "外陸資買賣超股數(不含外資自營商)",
            "投信買賣超股數",
            "自營商買賣超股數",
            "三大法人買賣超股數",
        ]
    )
    indices = [t["fields"].index(a) for a in keys]
    out = {}
    for r in t["data"]:
        if not stock(r[0]):
            continue
        assert r[0] not in out
        vals = [num(r[j]) for j in indices]
        if k == "institutional":
            for j in (4, 10, 14, 17):
                assert num(r[j - 2]) - num(r[j - 1]) == num(r[j])
            assert num(r[14]) + num(r[17]) == vals[2] and sum(vals[:3]) == vals[3]
        out[r[0]] = vals
    assert len(out) > 950
    return out


def extract(tmp):
    tmp.mkdir(parents=True, exist_ok=True)
    exkey = "TWT49U?startDate=20260101&endDate=20260531"
    ev = get(tmp, exkey, BASE + "rwd/zh/exRight/" + exkey + "&response=json")
    ex = {
        (r[11].split(",")[1], r[1]): [num(r[i]) for i in (3, 4, 9)]
        for r in ev["data"]
        if stock(r[1])
    }
    rows = []
    changed = []
    for month in range(1, 6):
        m = f"20260{month}01"
        z = get(
            tmp,
            "0050" + m,
            BASE + "exchangeReport/STOCK_DAY?response=json&date=" + m + "&stockNo=0050",
        )
        assert z["stat"] == "OK" and z["date"] == m and "0050" in z["title"]
        days = ["2026" + r[0][4:6] + r[0][-2:] for r in z["data"]]
        assert len(days) >= 10 and sorted(set(days)) == days
        for i, d in enumerate(days):
            iso = d[:4] + "-" + d[4:6] + "-" + d[6:]
            both = {}
            for k, query in API.items():
                key = k + iso + ".json"
                raw = get(
                    tmp,
                    key,
                    RAW + k + "/" + iso[:4] + "/" + iso[5:7] + "/" + iso + ".json",
                    True,
                )
                try:
                    data = external(raw, iso, k)
                except (AssertionError, KeyError, ValueError, TypeError) as err:
                    print("invalid fields", key, err, flush=True)
                    data = {}
                reason = (
                    "absent" if not raw else ("short" if len(data) < 950 else "sample")
                )
                if (
                    raw
                    and not data
                    and any(r.get("type") == "twse" for r in raw["data"])
                ):
                    reason = "invalid"
                if (
                    k == "price"
                    or "20260311" <= d <= "20260324"
                    or len(data) < 950
                    or i in (0, len(days) // 2, len(days) - 1)
                ):
                    off = get(
                        tmp,
                        k + d,
                        BASE + "rwd/zh/" + query + "&date=" + d + "&response=json",
                    )
                    auth = official(off, d, k)
                    common = auth.keys() & data.keys()
                    bad = [s for s in sorted(common) if data[s] != auth[s]]
                    audit[k + d].update(
                        reason=(
                            "full"
                            if k == "price"
                            and len(data) >= 950
                            and i not in (0, len(days) // 2, len(days) - 1)
                            else reason
                        ),
                        fields=[
                            sum(data[s][j] != auth[s][j] for s in common)
                            for j in range(len(FIELDS[k].split()))
                        ],
                        overlap=len(common),
                        mismatch=len(bad),
                        bad=bad[:5],
                        archive=len(data),
                        official=len(auth),
                    )
                    if bad:
                        print(
                            d,
                            k,
                            len(bad),
                            bad[0],
                            data[bad[0]],
                            auth[bad[0]],
                            flush=True,
                        )
                    if k == "price" and len(data) >= 950:
                        assert data.keys() == auth.keys(), d
                        for s in bad:
                            changed.append([d, s, audit[k + d]["reason"], *data[s]])
                    if k == "institutional" and "20260311" <= d <= "20260324":
                        audit[k + d]["exampleCheck"] = True
                        if (
                            i not in (0, len(days) // 2, len(days) - 1)
                            and len(data) >= 950
                        ):
                            audit[k + d]["reason"] = "example"
                    data = auth
                both[k] = data
            for s, p in sorted(both["price"].items()):
                rows.append(
                    [
                        d,
                        s,
                        *p,
                        *both["institutional"].get(s, [None] * 4),
                        *ex.get((d, s), [0] * 3),
                    ]
                )
    frame = pd.DataFrame(
        rows,
        columns=[
            "date",
            "code",
            "o",
            "h",
            "l",
            "c",
            "vol",
            "amt",
            "F",
            "T",
            "D",
            "A",
            "pre",
            "ref",
            "base",
        ],
    )
    assert not frame.duplicated(["date", "code"]).any()
    (ROOT / "source.json").write_text(
        json.dumps(audit, ensure_ascii=False, indent=1, sort_keys=True) + "\n"
    )
    (ROOT / "panel.csv.gz").write_bytes(
        gzip.compress(frame.to_csv(index=False, float_format="%.12g").encode(), mtime=0)
    )
    pd.DataFrame(
        changed, columns=["date", "code", "reason", "o", "h", "l", "c", "vol", "amt"]
    ).to_csv(ROOT / "differences.csv", index=False)
    print(frame.shape, frame.date.nunique())


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
