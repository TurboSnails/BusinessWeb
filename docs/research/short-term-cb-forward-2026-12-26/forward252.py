"""Public bond data only. At most one immutable signal and outcome per month."""

import hashlib
import json
import os
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from functools import wraps
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from historical252 import HERE, m, select
from score252 import HALT, evaluate, inspect, summary

# isort: split
from fetch230 import EM, MINUTE, get

CN = ZoneInfo("Asia/Shanghai")
BOOK = HERE / "observations"
HOLIDAYS = [
    (101, 103),
    (205, 213),
    (403, 405),
    (501, 505),
    (609, 609),
    (915, 915),
    (1001, 1007),
]


def sessions():
    ds = []
    for i in range(365):
        t = date(2027, 1, 1) + timedelta(days=i)
        if t.weekday() < 5 and not any(
            a <= 100 * t.month + t.day <= b for a, b in HOLIDAYS
        ):
            ds.append(t.isoformat())
    return ds


def schedule():
    ds = sessions()
    out = {}
    for i in range(1, 12):
        month = f"2027-{i:02}"
        days = [d for d in ds if d.startswith(month)]
        j = ds.index(days[-1]) + 1
        out[month] = {
            "signal": days[-6],
            "entry": days[-5],
            "target": ds[j],
            "exits": ds[j : j + 11],
        }
    out["2026-12"] = {
        "signal": "2026-12-24",
        "entry": "2026-12-25",
        "target": ds[0],
        "exits": ds[:11],
    }
    return dict(sorted(out.items()))


def bound(d, t):
    return datetime.fromisoformat(d + "T" + t).replace(tzinfo=CN)


def state(row, at):
    if at < bound(row["signal"], "15:00"):
        return "waiting"
    if at < bound(row["entry"], "09:15"):
        return "capture"
    return "missed"


def now():
    return datetime.now(CN)


def digest(obj):
    return hashlib.sha256(
        json.dumps(
            obj,
            ensure_ascii=False,
            sort_keys=True,
            allow_nan=False,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()


def write_once(path, payload, deadline=None):
    path.parent.mkdir(exist_ok=True, parents=True)
    content = {"payload": payload, "sha256": digest(payload)}
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as f:
        tmp = Path(f.name)
        json.dump(
            content, f, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2
        )
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())
    try:
        if deadline and now() >= deadline:
            raise TimeoutError("capture window closed")
        os.link(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def read(path):
    x = json.loads(path.read_text())
    if x["sha256"] != digest(x["payload"]):
        raise ValueError("snapshot changed")
    return x["payload"]


def retry(fn):
    @wraps(fn)
    def wrapped(*args, **kw):
        for attempt in range(3):
            try:
                return fn(*args, **kw)
            except (
                requests.RequestException,
                TimeoutError,
                ConnectionError,
                ValueError,
            ):
                if attempt == 2:
                    raise
                time.sleep(2 ** (attempt + 1))

    return wrapped


@retry
def daily(code):
    import akshare as ak

    fn = ak.fund_etf_hist_sina if code.startswith("51") else ak.bond_cb_daily_sina
    sym = ("sh" if code.startswith(("11", "51")) else "sz") + code
    bars = {}
    for t in fn(symbol=sym).itertuples():
        day = str(t.date)[:10]
        if day in bars:
            raise ValueError((code, day))
        bars[day] = [float(t.open), float(t.close), float(t.volume)]
    if not bars:
        raise ValueError(code)
    return bars


@retry
def universe(signal):
    # A complete page must span all potential issues, including the 270-day controls.
    data = get(
        EM + "/v1/get",
        reportName="RPT_BOND_CB_LIST",
        columns="SECURITY_CODE,SECURITY_NAME_ABBR,LISTING_DATE,ACTUAL_ISSUE_SCALE,VALUE_DATE,NOTICE_DATE_SH",
        sortColumns="LISTING_DATE",
        sortTypes="-1",
        pageSize=300,
        pageNumber=1,
        source="WEB",
        client="WEB",
    )["result"]["data"]
    floor = (date.fromisoformat(signal) - timedelta(days=270)).isoformat()
    if not data or data[-1]["LISTING_DATE"][:10] >= floor:
        raise ValueError("issue list truncated")
    info = {}
    for r in data:
        d = (r["LISTING_DATE"] or "")[:10]
        k = r["SECURITY_CODE"]
        if not d or d > signal or k.startswith("404"):
            continue
        issue = r["VALUE_DATE"][:10]
        if d[:7] != signal[:7] and issue < floor:
            continue
        if k in info or not (
            k.startswith(("11", "12")) and len(k) == 6 and k.isdigit()
        ):
            raise ValueError(k)
        notice = (r["NOTICE_DATE_SH"] or "")[:10]
        info[k] = {
            "listed": d,
            "issue": issue,
            "notice": notice if notice and notice <= signal else None,
            "name": r["SECURITY_NAME_ABBR"],
            "size": r["ACTUAL_ISSUE_SCALE"],
        }
    return info


@retry
def valuation(signal):
    z = get(
        EM + "/get",
        sty="ALL",
        st="date",
        sr="1",
        source="WEB",
        type="RPTA_WEB_KZZ_LS",
        filter=f"(DATE='{signal}')",
        p=1,
        ps=8000,
    )
    result = z.get("result") or {}
    if result.get("pages") != 1 or not result.get("data"):
        raise ValueError("missing valuation data")
    data = result["data"]
    if len(data) != len({x["ZCODE"] for x in data}) or any(
        x["DATE"][:10] != signal for x in data
    ):
        raise ValueError("wrong day or duplicate code")
    return {r["ZCODE"]: r for r in data}


def one(code, signal, values):
    if signal in HALT.get(code, {}):
        return {"suspension": HALT[code][signal]}
    time.sleep(0.45)
    hist = daily(code)
    if signal not in hist or code not in values:
        raise ValueError((code, "signal data incomplete"))
    p, r = values[code]["FCLOSE"], values[code]["SWAPOR"]
    if not p or p <= 0 or r is None or r <= -100 or min(hist[signal]) <= 0:
        raise ValueError((code, "invalid quote"))
    return hist[signal], [p, 100 * p / (100 + r)]


def calendar(signal):
    a, b = [
        sorted(d for d, t in daily(k).items() if d <= signal and min(t) > 0)[-51:]
        for k in ["511380", "510300"]
    ]
    if len(a) != 51 or a != b or a[-1] != signal:
        raise ValueError("trading calendar incomplete")
    return a


def shortlist(row, ds, info, snapshot):
    signal = row["signal"]
    if len(ds) != 51 or ds != sorted(set(ds)) or ds[-1] != signal:
        raise ValueError("invalid calendar")
    if set(snapshot) != set(info) or any(x["listed"] > signal for x in info.values()):
        raise ValueError("incorrect as-of snapshot")
    for k, t in snapshot.items():
        if isinstance(t, dict) and (
            not t.get("suspension") or HALT.get(k, {}).get(signal) != t["suspension"]
        ):
            raise ValueError("unverified suspension")
    snapshot = {k: t for k, t in snapshot.items() if not isinstance(t, dict)}
    q = {k: {signal: t[0]} for k, t in snapshot.items()}
    em = {k: {signal: t[1]} for k, t in snapshot.items()}
    old, pairs, counts = select(ds, info, q, em, row["target"], len(ds), 1)
    names = set(pairs) | {k for v in pairs.values() for k in v}
    caps = {
        k: min(m.mill(q[k][signal][1]) * 105 // 100, m.bound(q[k][signal][1], True))
        / 1000
        for k in sorted(names)
    }
    tickets = sorted(pairs, key=lambda k: (-info[k]["size"], k))[:10]
    qty = {k: int(10000 / (caps[k] * 1.0015)) * 10 for k in tickets}
    return {"counts": counts, "old": old, "pairs": pairs, "limits": caps, "qty": qty}


def capture(row):
    d = row["signal"]
    ds = calendar(d)
    values = valuation(d)
    info = {
        k: x
        for k, x in universe(d).items()
        if (x["listed"][:7] == d[:7] or x["listed"] <= ds[0])
        and (not x["notice"] or x["notice"] > d)
    }
    with ThreadPoolExecutor(3) as pool:
        snapshot = dict(
            zip(info, pool.map(lambda k: one(k, d, values), info), strict=True)
        )
    slate = shortlist(row, ds, info, snapshot)
    return {
        "calendar": ds,
        "info": info,
        "prices": snapshot,
        "orders": slate,
        "status": "frozen" if slate["pairs"] else "empty",
    }


def ensure(row, path):
    if path.exists():
        payload = read(path)
        if row != payload["schedule"]:
            raise ValueError("schedule changed")
        if payload["status"] in ("empty", "frozen"):
            timestamp = datetime.fromisoformat(payload["recorded"])
            if state(row, timestamp) != "capture":
                raise ValueError("invalid capture time")
            if payload["orders"] != shortlist(
                row, payload["calendar"], payload["info"], payload["prices"]
            ):
                raise ValueError("frozen ticket mismatch")
        return payload
    phase = state(row, now())
    if phase == "waiting":
        return None
    ticket = capture(row) if phase == "capture" else {"status": "missed"}
    stamp = now()
    if state(row, stamp) != phase:
        raise TimeoutError("registration expired")
    payload = ticket | {"recorded": stamp.isoformat(), "schedule": row}
    write_once(
        path, payload, bound(row["entry"], "09:15") if phase == "capture" else None
    )
    return payload


def carried():
    h = json.loads((HERE / "history.json").read_text())["2026-12"]
    s = json.loads((HERE / "scores.json").read_text())["2026-12"]["records"]
    assert all(
        x["open"]["status"] == "pending" and x["five"]["status"] == "pending"
        for x in s.values()
    )
    return {
        "schedule": schedule()["2026-12"],
        "status": "historical_open",
        "pairs": h["pairs"],
        "size": h["size"],
        "entries": s,
        "close": {k: q[h["entry"]][1] for k, q in h["daily"].items()},
    }


@retry
def bars_for(k, dates):
    time.sleep(0.35)
    sym = ("sh" if k.startswith("11") else "sz") + k
    data = get(MINUTE, symbol=sym, scale=5, ma="no", datalen=5001)
    if not data:
        raise ValueError("missing five minute series")
    return {
        d: [
            [
                t["day"][11:16],
                *[float(t[j]) for j in ("open", "high", "low", "close", "volume")],
            ]
            for t in data
            if t["day"][:10] == d
        ]
        for d in dates
    }


def observations(k, row, today, existing):
    days = [row["entry"], *[x for x in row["exits"] if x <= today]]
    if existing:
        days = days[1:]
    hist = daily(k)
    mini = bars_for(k, days)
    return {
        "daily": {d: t for d, t in hist.items() if row["entry"] <= d <= today},
        "bars": mini,
    }


def close_one(payload, k, raw):
    row = payload["schedule"]
    carry = payload["status"] == "historical_open"
    hist = raw["daily"]
    if carry:
        entry = payload["entries"][k]["entry"]
        ref = payload["entries"][k]["prior"]
    else:
        d = row["entry"]
        entry = inspect(k, d, raw["bars"][d], hist.get(d))
        ref = payload["prices"][k][0][1]
    out = {"entry": entry, "prior": ref, "exits": {}}
    exits = []
    for d in row["exits"]:
        if d not in raw["bars"]:
            break
        quote = inspect(k, d, raw["bars"][d], hist.get(d))
        earlier = [
            a
            for a, t in hist.items()
            if a < d and min(t) > 0 and (not carry or a > row["entry"])
        ]
        prev = (
            hist[max(earlier)][1]
            if earlier
            else (payload["close"][k] if carry else ref)
        )
        exits.append((d, prev, quote))
        out["exits"][d] = quote
        for a in ("open", "five"):
            out[a] = evaluate(ref, a, entry, exits)
        if all("net" in out[a] for a in ("open", "five")):
            break
    return out


def settle(payload, asof):
    row = payload["schedule"]
    last = min(row["exits"][-1], asof)
    carry = payload["status"] == "historical_open"
    pairs = payload["pairs"] if carry else payload["orders"]["pairs"]
    sizes = (
        payload["size"] if carry else {k: v["size"] for k, v in payload["info"].items()}
    )
    names = sorted(set(pairs) | {k for controls in pairs.values() for k in controls})
    with ThreadPoolExecutor(3) as pool:
        data = dict(
            zip(
                names,
                pool.map(lambda k: observations(k, row, last, carry), names),
                strict=True,
            )
        )
    entries = {k: close_one(payload, k, v) for k, v in data.items()}
    if any(
        "net" not in entry[a] for entry in entries.values() for a in ("open", "five")
    ):
        return None
    return {
        "source_hash": digest(payload),
        "historical": carry,
        "asof": last,
        "quotes": data,
        "records": entries,
        "summary": summary(pairs, sizes, entries),
        "recorded": now().isoformat(),
    }


def process():
    status = {}
    if read(HERE / "dates.json") != schedule():
        raise ValueError("calendar changed")
    # A pending outcome should never consume a later signal's capture window.
    for month, row in schedule().items():
        if month != "2026-12" and state(row, now()) == "capture":
            ensure(row, BOOK / (month + ".json"))
    for month, row in schedule().items():
        path = BOOK / (month + ".json")
        outcome = BOOK / (month + "-result.json")
        if month == "2026-12":
            payload = read(HERE / "carry.json")
            if payload != carried():
                raise ValueError("carried prices changed")
        else:
            payload = ensure(row, path)
        if not payload:
            status[month] = "waiting"
            continue
        status[month] = payload["status"]
        if status[month] not in ("frozen", "historical_open"):
            continue
        if outcome.exists():
            score = read(outcome)
            if score["source_hash"] != digest(payload):
                raise ValueError("mismatched signal and result")
            status[month] = "historical_closed" if score["historical"] else "closed"
        elif now() >= bound(row["target"], "16:30"):
            result = settle(payload, now().date().isoformat())
            if result is None:
                status[month] = "unresolved"
            else:
                write_once(outcome, result)
                status[month] = (
                    "historical_closed" if result["historical"] else "closed"
                )
    return status


if __name__ == "__main__":
    print(json.dumps(process(), indent=2))
