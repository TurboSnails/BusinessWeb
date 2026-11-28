"""L-053 independent historical calculation. Run from any directory with Python 3."""
import argparse
from hashlib import sha256
import json
from math import fsum, prod, sqrt
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
STUDY = HERE.parent
ROOT = HERE.parents[3]
DATA = ROOT / "data-raw/lowvol-core-cn"
RF = 0.015 / 252
FEE = 0.002
TAX = .05
REBALANCE_COST = .001
STUDY_ID = "L-053"
PREREG_COMMIT = "38353f6c"
RATES_INPUT = Path("data-raw/erp-timing-cn/raw/em_bond_10y.json")
RATES_SHA256 = "7a110108b52a08e87d61b2ff938c31794262ddd35ab5a9d822cfa4d65d8874c8"
WINDOWS = {
    "W1": ("2014-01-02", "2023-10-31", 2391),
    "W1a": ("2014-01-02", "2018-12-28", 1220),
    "W1b": ("2019-01-02", "2023-10-31", 1171),
    "W2": ("2023-11-01", "2026-11-27", 746),
    "E1": ("2006-01-05", "2013-12-18", 1930),
}
THRESHOLDS = {
    "C1": dict(vol=.85, half_vol=.90, mdd=.05, loss=.80, beta_ratio=.91, beta_loss=.90,
               ann_gap=.015, falsify=.95),
    "C2": dict(vol=.95, half_vol=.97, mdd=.02, loss=.93, beta_ratio=.98, beta_loss=.97,
               ann_gap=.005, falsify=.99),
}
E2_CODES = ["H20955", "H20740", "H20782", "H00803", "H00015", "H00922"]


def verified_json(path, digest):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != digest:
        raise ValueError(f"SHA-256 mismatch: {path}")
    return json.loads(raw)


def load_indices():
    codes = ["H20269", "H30269", "H00300", "000300", "N00300", "H00906", "H00985",
             *E2_CODES, "H00951", "399986"]
    source = (DATA / "SOURCES.md").read_text().split("## 7.", 1)[1]
    raw = DATA / "raw/prereg"
    closes, hashes = {}, {}
    for code in codes:
        name = f"perf-{code}-20041128-20261128.json"
        line = next(line for line in source.splitlines() if f"`{name}`" in line)
        fields = [field.strip() for field in line.strip("|").split("|")]
        hashes[code] = re.findall(r"`([a-f0-9]{64})`", line)[0]
        records = verified_json(raw / name, hashes[code])["data"]
        closes[code] = {}
        for row in records:
            day, close = row["tradeDate"], row["close"]
            if day == "20041128":
                continue
            day = f"{day[:4]}-{day[4:6]}-{day[6:]}"
            if day in closes[code] or not close > 0:
                raise ValueError(f"Invalid close: {code} {day}")
            closes[code][day] = close
        if len(closes[code]) != int(fields[4]):
            raise ValueError(f"Unexpected input row count: {code}")
    return closes, hashes


def mean(series):
    return fsum(series) / len(series)


def sd(series):
    center = mean(series)
    return sqrt(fsum((value - center) ** 2 for value in series) / (len(series) - 1))


def cross(left, right):
    return fsum(a * b for a, b in zip(left, right, strict=True))


def ols(x, y):
    avg_x, avg_y = mean(x), mean(y)
    xc = [a - avg_x for a in x]
    ssx = cross(xc, xc)
    beta = fsum(a * (b - avg_y) for a, b in zip(xc, y, strict=True)) / ssx
    alpha = avg_y - beta * avg_x
    resid = [b - (alpha + beta * a) for a, b in zip(x, y, strict=True)]
    se = sqrt(cross(resid, resid) / ((len(x) - 2) * ssx))
    return alpha, beta, resid, se


def newey_west(x, y):
    alpha, beta, resid, _ = ols(x, y)
    center = mean(x)
    scores = [(a - center) * e for a, e in zip(x, resid, strict=True)]
    xx = fsum((a - center) ** 2 for a in x)
    meat = cross(scores, scores)
    for lag in range(1, 4):
        meat += 2 * (1 - lag / 4) * cross(scores[lag:], scores[:-lag])
    y_center = mean(y)
    return dict(alpha=alpha, beta=beta, R2=1 - cross(resid, resid) /
                fsum((a - y_center) ** 2 for a in y), neweyWest_t=beta * xx / sqrt(meat),
                observations=len(x), neweyWest_se=sqrt(meat) / xx)


def compound(series):
    return prod(1 + x for x in series) - 1


def annualized(series):
    return (1 + compound(series)) ** (252 / len(series)) - 1


def metrics(series):
    nav = peak = 1.0
    mdd = 0.0
    for value in series:
        nav *= 1 + value
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    volatility = sd(series)
    return dict(sigma=volatility * sqrt(252), MDD=mdd, sharpe=(mean(series) - RF) /
                volatility * sqrt(252), annualized=nav ** (252 / len(series)) - 1)


def ratio(numerator, denominator):
    return numerator / denominator if denominator else None


class Prices:
    def __init__(self, closes):
        self.closes = closes
        self.calendar = sorted(closes["000300"])
        self.positions = {day: i for i, day in enumerate(self.calendar)}

    def previous(self, day):
        i = self.positions[day]
        if not i:
            raise ValueError(f"No previous trading day for {day}")
        return self.calendar[i - 1]

    def days(self, start, end):
        return [day for day in self.calendar if start <= day <= end]

    def returns(self, days, code, price_code=None, tax=0, fee=0):
        result = []
        for day in days:
            previous = self.previous(day)
            tr = self.closes[code][day] / self.closes[code][previous] - 1
            if price_code:
                pr = self.closes[price_code][day] / self.closes[price_code][previous] - 1
                tr -= tax * (tr - pr)
            result.append(tr - fee / 252)
        return result

    def tilt(self, days, broad, lowvol, target):
        weight = target
        result, turnover = [], []
        for day, b, s in zip(days, broad, lowvol, strict=True):
            gross = (1 - weight) * (1 + b) + weight * (1 + s)
            weight *= (1 + s) / gross
            position = self.positions[day]
            next_day = self.calendar[position + 1] if position + 1 < len(self.calendar) else None
            trade = 2 * abs(weight - target) if next_day is None or day[:7] != next_day[:7] else 0
            if next_day is None or day[:7] != next_day[:7]:
                weight = target
            result.append(gross * (1 - REBALANCE_COST * trade) - 1)
            turnover.append(trade)
        return result, turnover

    def strategy(self, days, tax=TAX, fee=FEE, target=.30):
        broad = self.returns(days, "H00300", "000300", tax, FEE)
        lowvol = self.returns(days, "H20269", "H30269", tax, fee)
        tilt, turnover = self.tilt(days, broad, lowvol, target)
        return broad, lowvol, tilt, turnover


def excess(returns):
    return [value - RF for value in returns]


def dimson(x, y, lagged):
    a = demean(x)
    b, c = demean(lagged), demean(y)
    aa, bb, ab = cross(a, a), cross(b, b), cross(a, b)
    ac, bc = cross(a, c), cross(b, c)
    return ((bb - ab) * ac + (aa - ab) * bc) / (aa * bb - ab ** 2)


def demean(values):
    center = mean(values)
    return [value - center for value in values]


def day_mask(length, events):
    mask = [False] * length
    for event in events:
        mask[event["startIndex"]:event["stopIndex"]] = [True] * (
            event["stopIndex"] - event["startIndex"])
    return mask


def beta_by_regime(b, s, events, initial_b=None, excluded=()):
    mask = day_mask(len(b), events)
    omitted = day_mask(len(b), excluded)
    answer = {}
    for bear, label in [(True, "D"), (False, "N")]:
        positions = [i for i, state in enumerate(mask) if state == bear and not omitted[i]]
        if len(positions) < 3:
            answer[f"beta_{label}"] = None
            answer[f"dimsonBeta_{label}"] = None
            continue
        answer[f"beta_{label}"] = ols([b[i] for i in positions], [s[i] for i in positions])[1]
        if initial_b is None:
            positions = [i for i in positions if i]
        answer[f"dimsonBeta_{label}"] = dimson(
            [b[i] for i in positions], [s[i] for i in positions],
            [b[i - 1] if i else initial_b for i in positions])
    for prefix, field in [("beta", "betaRatio"), ("dimsonBeta", "dimsonBetaRatio")]:
        bear_beta = answer[f"{prefix}_D"]
        normal_beta = answer[f"{prefix}_N"]
        answer[field] = (ratio(bear_beta, normal_beta)
                         if bear_beta is not None and normal_beta is not None else None)
    return answer


def historical_swings(days, closes):
    """Check frozen event dates on the designated exchange calendar."""
    peak_day = days[0]
    peak_price = closes[peak_day]
    trough_day = None
    events = []
    for day in days[1:]:
        price = closes[day]
        if trough_day is None:
            if price > peak_price:
                peak_day, peak_price = day, price
            elif price <= .80 * peak_price:
                trough_day, trough_price = day, price
        elif price < trough_price:
            trough_day, trough_price = day, price
        elif price >= 1.20 * trough_price:
            events.append((peak_day, trough_day, day))
            peak_day, peak_price, trough_day = day, price, None
    if trough_day is not None:
        events.append((peak_day, trough_day, None))
    return events


def date_segments(days, segments):
    positions = {day: i for i, day in enumerate(days)}
    return [dict(row, startIndex=positions[row["peak"]] + 1, stopIndex=positions[row["end"]] + 1)
            for row in segments]


def segment_returns(events, series):
    rows = []
    for event in events:
        window = slice(event["startIndex"], event["stopIndex"])
        row = {key: value for key, value in event.items() if key not in ("startIndex", "stopIndex")}
        row.update({name: compound(returns[window]) for name, returns in series.items()})
        row["days"] = window.stop - window.start
        row["delta"] = row["S"] - row["Bbeta"]
        rows.append(row)
    return rows


def loss_ratios(rows):
    loss = fsum(row["S"] for row in rows)
    return {field: ratio(loss, fsum(row[leg] for row in rows))
            for field, leg in [("L", "B"), ("Lbeta", "Bbeta"), ("Lstar", "Bstar")]}


def placebo(b, residuals, alpha, beta, events, actual, denominator):
    n = len(b)
    shifts = list(range(250, n - 250 + 1, 21))
    if not shifts or actual is None:
        return None
    fitted = [RF + alpha + beta * value for value in b]
    null = [
        fsum(compound(fitted[i] + residuals[(i + k) % n]
                      for i in range(event["startIndex"], event["stopIndex"])) for event in events)
        / denominator for k in shifts
    ]
    count = sum(value <= actual for value in null)
    return dict(K=len(shifts), firstShift=shifts[0], lastShift=shifts[-1], le=count,
                p=(count + 1) / (len(shifts) + 1), nullLbeta=null)


def analyze(broad, strategy, events, initial_b=None, *, include_placebo=False):
    b, s = excess(broad), excess(strategy)
    alpha, beta, resid, _ = ols(b, s)
    bm, sm = metrics(broad), metrics(strategy)
    k = sm["sigma"] / bm["sigma"]
    controls = dict(Bbeta=[RF + beta * value for value in b],
                    Bstar=[RF + k * value for value in b])
    series = dict(S=strategy, B=broad, **controls)
    rows = segment_returns(events, series)
    losses = loss_ratios(rows)
    answer = dict(S=sm, B=bm, **{name: metrics(values) for name, values in controls.items()},
                  sigmaRatio=k, beta=beta, alpha=alpha, trackingError=sd(
                      [a - c for a, c in zip(s, b, strict=True)]) * sqrt(252),
                  rho=beta / k, days=len(broad), daysD=sum(row["days"] for row in rows),
                  **losses, **beta_by_regime(b, s, events, initial_b), segments=rows)
    answer["daysN"] = answer["days"] - answer["daysD"]
    if include_placebo:
        answer["placebo"] = placebo(b, resid, alpha, beta, events, losses["Lbeta"],
                                    fsum(row["Bbeta"] for row in rows))
    leave_out = []
    for i, row in enumerate(rows):
        keep = events[:i] + events[i + 1:]
        omit = [events[i]]
        ratios = loss_ratios(rows[:i] + rows[i + 1:])
        leave_out.append(dict(peak=row["peak"], **ratios,
                              **beta_by_regime(b, s, keep, initial_b, excluded=omit),
                              betaRatioWithOmittedDaysAsNormal=
                              beta_by_regime(b, s, keep, initial_b)["betaRatio"]))
    best = max(range(len(rows)), key=lambda i: rows[i]["delta"])
    positive = fsum(max(row["delta"], 0) for row in rows)
    answer["leaveOneOut"] = leave_out
    answer["dominantEvent"] = dict(peak=rows[best]["peak"], delta=rows[best]["delta"],
                                   positiveFraction=ratio(rows[best]["delta"], positive),
                                   leaveOut=leave_out[best])
    if len(events) >= 2 and [event["peak"] for event in events[:2]] == ["2015-06-08", "2015-12-22"]:
        merged = dict(events[0], **{key: events[1][key] for key in ("end", "stopIndex")})
        merged_events = [merged, *events[2:]]
        merged_rows = segment_returns(merged_events, series)
        answer["merged2015"] = dict(**loss_ratios(merged_rows),
                                   **beta_by_regime(b, s, merged_events, initial_b),
                                   segments=merged_rows)
    return answer, series


def monthly(days, series):
    grouped = {}
    for day, value in zip(days, series, strict=True):
        grouped.setdefault(day[:7], []).append(value)
    return {month: compound(values) for month, values in grouped.items()}


def rolling_36(days, s, b):
    length = 36 * 21
    windows = []
    for stop in range(length, len(days) + 1):
        start = stop - length
        nav_s = prod(1 + value for value in s[start:stop])
        nav_b = prod(1 + value for value in b[start:stop])
        windows.append(dict(start=days[start], end=days[stop-1], relativeNAV=nav_s/nav_b-1))
    return min(windows, key=lambda row: row["relativeNAV"])


def beta_drift(broad, lowvol):
    b, s = excess(broad), excess(lowvol)
    edges = list(range(0, len(b) - 125, 126)) + [len(b)]
    blocks = []
    for start, stop in zip(edges, edges[1:]):
        _, beta, _, se = ols(b[start:stop], s[start:stop])
        blocks.append(dict(size=stop-start, beta=beta, se=se))
    betas = [block["beta"] for block in blocks]
    avg_beta, var_beta = mean(betas), sd(betas) ** 2
    mean_se2 = mean([block["se"] ** 2 for block in blocks])
    drift = sqrt(max(0, var_beta - mean_se2)) / avg_beta
    table = [(0.30, .233), (0.35, .269), (0.40, .310)]
    return dict(estimate=drift, trigger=.191, recalibrate=drift > .191, blocks=blocks,
                meanBeta=avg_beta, varBeta=var_beta, meanSe2=mean_se2,
                minimumModelDrift=next((model for model, median in table if drift <= median), None)
                if drift > .191 else None)


def relative_monthly(days, left, right):
    a, b = monthly(days, left), monthly(days, right)
    return {month: a[month] - b[month] for month in a}


def rates_report(days, series):
    rates = verified_json(ROOT / RATES_INPUT, RATES_SHA256)
    months = {}
    for row in sorted(rates["rows"]):
        if "2013-12" <= row[0][:7] <= "2023-10" and row[3] is not None:
            months[row[0][:7]] = row[3]
    y = list(relative_monthly(days, series["S"], series["Bbeta"]).values())
    values = list(months.values())
    x = [new - old for old, new in zip(values, values[1:])]
    report = newey_west(x, y)
    for name, sign in [("up", 1), ("down", -1), ("unchanged", 0)]:
        subset = [ret for delta, ret in zip(x, y, strict=True)
                  if (delta > 0) - (delta < 0) == sign]
        report[name] = dict(count=len(subset), meanExcess=mean(subset) if subset else None)
    report["rateTailwind"] = report["beta"] < 0 and abs(report["neweyWest_t"]) >= 2
    return report


def efficiency(name, whole, halves):
    threshold = THRESHOLDS[name]
    return dict(G6=whole["S"]["sharpe"] >= whole["B"]["sharpe"] - .02 and all(
                    h["S"]["sharpe"] >= h["B"]["sharpe"] - .05 for h in halves),
                G7=whole["S"]["annualized"] >= whole["B"]["annualized"] - threshold["ann_gap"])


def decision(name, whole, halves, c1_vol, alternative, costs, w2):
    t = THRESHOLDS[name]
    mdd_gain = whole["S"]["MDD"] - whole["B"]["MDD"]
    gates = dict(
        G1=whole["sigmaRatio"] <= t["vol"] and all(h["sigmaRatio"] <= t["half_vol"] for h in halves)
           and (name == "C1" or c1_vol <= .98),
        G2=mdd_gain >= t["mdd"] and whole["L"] <= t["loss"],
        G3=whole["betaRatio"] <= t["beta_ratio"] and whole["Lbeta"] <= t["beta_loss"],
        G4=whole["S"]["MDD"] - whole["Bstar"]["MDD"] >= -.01,
        G5=whole["placebo"]["holmP"] <= .10,
        **efficiency(name, whole, halves))
    dominant = whole["dominantEvent"]
    d2 = (dominant["leaveOut"]["Lbeta"] > 1 or dominant["leaveOut"]["betaRatio"] > t["beta_ratio"]
          or (dominant["positiveFraction"] is not None and dominant["positiveFraction"] > .5))
    downgrade = dict(D1=(w2["sigmaRatio"] >= 1 or w2["S"]["MDD"] < w2["B"]["MDD"])
                     if w2 is not None else None, D2=d2,
                     D3=any(not (case[name]["G6"] and case[name]["G7"]) for case in costs.values()),
                     D4=any(value > t["vol"] for value in alternative.values()))
    if whole["sigmaRatio"] >= t["falsify"] or (mdd_gain < 0 and whole["L"] >= 1):
        grade, label = 1, "不通过（同仓位降波动或少跌被证伪）"
    elif all(gates.values()) and not any(downgrade.values()):
        grade, label = 2, "历史核对未证伪"
    elif all(gates[key] for key in ("G1", "G2", "G6", "G7")):
        grade, label = 3, "历史核对：同仓位降波动未证伪，超出降仓未证实"
    else:
        grade, label = 4, "不稳定"
    return dict(gates=gates, downgrade=downgrade, grade=grade, label=label,
                historicalNoBeyondDeRisking=(whole["Lbeta"] > 1 and whole["S"]["MDD"] < whole["Bstar"]["MDD"]),
                dimsonChangesBetaGate=(whole["dimsonBetaRatio"] <= t["beta_ratio"]) !=
                (whole["betaRatio"] <= t["beta_ratio"]),
                lowLbetaWithBetaGateFailure=whole["Lbeta"] <= t["beta_loss"] and
                whole["betaRatio"] > t["beta_ratio"], mddGain=mdd_gain, preliminary=w2 is None)


def e5_tracking(prices):
    """Use only snapshots listed with SHA-256 in SOURCES.md."""
    source = (DATA / "SOURCES.md").read_text()
    result = {}
    for code, inception, fee in [("512890", "2018-12-19", .006), ("563020", "2023-12-06", FEE)]:
        nav = {}
        for line in source.splitlines():
            paths = re.findall(r"`([^ `]+\.json)`", line)
            hashes = re.findall(r"`([a-f0-9]{64})`", line)
            if not paths or not hashes or not any(code in path for path in paths):
                continue
            name = paths[0]
            if not re.search(r"nav|lsjz|fund", name, re.I):
                continue
            paths = [DATA / name, DATA / "raw" / name, DATA / "raw/prereg" / name]
            path = next((path for path in paths if path.exists()), None)
            if path is None:
                continue
            obj = verified_json(path, hashes[0])
            if isinstance(obj, dict) and "Data" in obj:
                rows = obj["Data"]["LSJZList"]
            else:
                rows = obj if isinstance(obj, list) else obj.get("rows", obj.get("data"))
            if not isinstance(rows, list):
                raise ValueError(f"Unrecognized ETF NAV schema: {path}")
            for row in rows:
                day = row.get("FSRQ", row.get("date"))
                unit = row.get("DWJZ", row.get("nav", row.get("unitNav")))
                dividend = row.get("FHFCZ", row.get("dividend", 0)) or 0
                if isinstance(dividend, str):
                    found = re.fullmatch(r"(?:每份)?(?:派现金|分红)?([\d.]+)(?:元)?", dividend.strip())
                    if found is None:
                        raise ValueError(f"Unrecognized ETF distribution: {code} {day} {dividend}")
                    dividend = found[1]
                if day and unit and day >= inception and day in prices.positions:
                    record = float(unit), float(dividend)
                    if day in nav and nav[day] != record:
                        raise ValueError(f"Inconsistent ETF NAV: {code} {day}")
                    nav[day] = record
        if not nav:
            result[code] = dict(status="not_computed", reason="SOURCES.md 尚无带完整 SHA-256 的净值快照")
            continue
        dates = sorted(nav)
        days = prices.days(dates[0], dates[-1])
        if dates != days or len(days) < 2:
            raise ValueError(f"Incomplete overlapping ETF calendar: {code}")
        fund = [(nav[now][0] + nav[now][1]) / nav[prev][0] - 1 + fee / 252
                for prev, now in zip(days, days[1:])]
        index = prices.returns(days[1:], "H20269", "H30269", .05)
        error = [left - right for left, right in zip(fund, index, strict=True)]
        result[code] = dict(status="calculated", startBase=days[0], end=days[-1], days=len(fund),
                            trackingDifference=annualized(fund)-annualized(index),
                            trackingError=sd(error) * sqrt(252))
    return result


def history(read_w2=False):
    closes, hashes = load_indices()
    prices = Prices(closes)
    counts = json.loads((STUDY / "count-results.json").read_text())["lSegments"]
    index_paths = {code: str(DATA.relative_to(ROOT) / "raw/prereg" /
                            f"perf-{code}-20041128-20261128.json") for code in hashes}
    inputs = {code: dict(file=index_paths[code], sha256=digest) for code, digest in hashes.items()}
    inputs["em_bond_10y"] = dict(file=str(RATES_INPUT), sha256=RATES_SHA256)
    meta = dict(study=STUDY_ID, prereg=f"{STUDY.relative_to(ROOT)}/PREREG.md（v2，冻结提交 {PREREG_COMMIT}）",
                lastDateUsed=WINDOWS["W2" if read_w2 else "W1"][1], rfDaily=RF, fee=FEE, tau=TAX,
                rebalanceCost=REBALANCE_COST, clarification="CLARIFY-1", status="暂定（W2 待读）")
    output = dict(meta=meta, inputs=inputs, indexSHA256=hashes, calendar="000300",
                  omittedNonTradingDate="2018-06-18", W2={"status": "暂定（W2 待读）"},
                  historicalOnly=True)
    if "2018-06-18" in prices.positions or "2018-06-18" not in closes["H00300"]:
        raise ValueError("Unexpected 2018 Dragon Boat Festival calendar")
    check_end = WINDOWS["W2" if read_w2 else "W1"][1]
    independent_swings = historical_swings(prices.days("2004-12-31", check_end), closes["H00300"])
    datasets, controls = {}, {}
    w1_days = prices.days(*WINDOWS["W1"][:2])
    w1_positions = {day: i for i, day in enumerate(w1_days)}
    w1_legs = prices.strategy(w1_days)
    for window, (start, end, expected_days) in WINDOWS.items():
        if window == "W2" and not read_w2:
            continue
        days = prices.days(start, end)
        if len(days) != expected_days or days[0] != start or days[-1] != end:
            raise ValueError(f"Unexpected {window} calendar: {len(days)}")
        segments = counts[window]
        if window == "W2":
            segments = [dict(segment, end=end, truncated=True) if not segment["complete"] else segment
                        for segment in segments]
        diagnosed = [(segment["peak"], segment["end"]) for segment in segments]
        recalculated = [(peak, min(trough, end) if confirmed is not None else end)
                        for peak, trough, confirmed in independent_swings if start <= peak <= end]
        if recalculated != diagnosed:
            raise ValueError(f"{window} independent event dates {recalculated} != {diagnosed}")
        events = date_segments(days, segments)
        if window in ("W1", "W1a", "W1b"):
            selection = slice(w1_positions[start], w1_positions[end] + 1)
            broad, lowvol, tilt, turnover = (leg[selection] for leg in w1_legs)
        else:
            broad, lowvol, tilt, turnover = prices.strategy(days)
        prior = prices.returns([prices.previous(start)], "H00300", "000300", TAX, FEE)[0] - RF
        datasets[window] = days, events, broad, lowvol, tilt
        stats = dict(days=len(days), start=start, end=end, base=prices.previous(start), B=metrics(broad),
                     segmentDatesVerified=True,
                     C2Turnover=fsum(turnover), C2Rebalances=sum(value != 0 for value in turnover))
        controls[window] = {}
        for name, strategy in [("C1", lowvol), ("C2", tilt)]:
            stats[name], controls[window][name] = analyze(broad, strategy, events, prior, include_placebo=window=="W1")
        output[window] = stats
    whole = output["W1"]
    holm = 0
    candidates = sorted(THRESHOLDS, key=lambda name: whole[name]["placebo"]["p"])
    for i, name in enumerate(candidates):
        p = whole[name]["placebo"]["p"]
        holm = min(1, max(holm, (len(candidates)-i) * p))
        whole[name]["placebo"]["holmP"] = holm
        if whole[name]["placebo"]["K"] != 91:
            raise ValueError("W1 placebo grid should have 91 shifts")
    days, events, broad, lowvol, tilt = datasets["W1"]
    rho = ols(broad, lowvol)[1] * sd(broad) / sd(lowvol)
    whole["JensenBaseline"] = dict(rho=rho, pureDiversification=sqrt(.58 + .42 * rho),
                                   actualC2=whole["C2"]["sigmaRatio"],
                                   actualMinusBaseline=whole["C2"]["sigmaRatio"]-sqrt(.58+.42*rho))
    whole["betaDrift"] = beta_drift(broad, lowvol)
    whole["rates"] = rates_report(days, controls["W1"]["C1"])
    for name, leg in [("C1", lowvol), ("C2", tilt)]:
        whole[name]["rolling36Worst"] = rolling_36(days, leg, broad)
        whole[name]["crash2015"] = whole[name]["segments"][0]
    versions = {}
    for start, end in [("2014-01-02", "2020-12-31"), ("2021-01-04", "2023-10-31")]:
        select = [i for i, day in enumerate(days) if start <= day <= end]
        versions[f"{start}/{end}"] = {name: sd([leg[i] for i in select]) / sd([broad[i] for i in select])
                                      for name, leg in [("C1", lowvol), ("C2", tilt)]}
    whole["methodologyVersions"] = versions
    alternate = {}
    for code in ("H00906", "H00985"):
        baseline = prices.returns(days, code, fee=FEE)
        alternate[code] = dict(metrics(baseline), sigmaRatios={name: sd(leg)/sd(baseline)
                               for name, leg in [("C1", lowvol), ("C2", tilt)]})
    whole["alternateBenchmarks"] = alternate
    explore = {}
    for window in ("W1", "E1"):
        dates, sections, _, _, _ = datasets[window]
        reference = prices.returns(dates, "H00300", fee=FEE)
        prior = prices.returns([prices.previous(dates[0])], "H00300", fee=FEE)[0] - RF
        explore[window] = {code: analyze(reference, prices.returns(dates, code, fee=FEE), sections, prior)[0]
                           for code in E2_CODES}
    output["E2"] = explore
    output["E3"] = {}
    for code in ("H00951", "399986"):
        bank = prices.returns(days, code)
        market_tr = prices.returns(days, "H00300")
        x = list(relative_monthly(days, bank, market_tr).values())
        y = list(relative_monthly(days, lowvol, broad).values())
        output["E3"][code] = newey_west(x, y)
    prior = prices.returns([prices.previous(days[0])], "H00300", "000300", TAX, FEE)[0] - RF
    output["E4"] = analyze(broad, prices.strategy(days, target=.50)[2], events, prior)[0]
    e5 = e5_tracking(prices) if read_w2 else {
        code: dict(status="not_computed", reason="CLARIFY-1 A13 本轮未取 ETF 净值")
        for code in ("512890", "563020")}
    computed_funds = sum(fund["status"] == "calculated" for fund in e5.values())
    output["E5"] = dict(status={0: "not_computed", 1: "partial", 2: "calculated"}[computed_funds], **e5)
    estimate = e5["512890"].get("trackingDifference")
    e6_end = prices.calendar[-1] if read_w2 else WINDOWS["W1"][1]
    e6_days = prices.days("2013-02-18", e6_end)
    e6_model = annualized(prices.returns(e6_days, "H00300", "000300", .05))
    e6_official = annualized(prices.returns(e6_days, "N00300"))
    output["E6"] = dict(start=e6_days[0], base=prices.previous(e6_days[0]), end=e6_days[-1], model=e6_model, N00300=e6_official,
                        annualizedDifference=e6_model-e6_official)
    sensitivity_fee = FEE + abs(estimate) if estimate is not None and estimate < -.006 else .006
    costs = {}
    for key, tax, fee in [("tau0", 0, FEE), ("tau10", .10, FEE), ("fee", .05, sensitivity_fee)]:
        rows = {name: [] for name in THRESHOLDS}
        case_legs = prices.strategy(w1_days, tax, fee)
        for window in ("W1", "W1a", "W1b"):
            dates = datasets[window][0]
            span = slice(w1_positions[dates[0]], w1_positions[dates[-1]] + 1)
            b, s, c = (leg[span] for leg in case_legs[:3])
            for name, leg in [("C1", s), ("C2", c)]:
                rows[name].append(dict(S=metrics(leg), B=metrics(b)))
        costs[key] = {"tau": tax, "sFee": fee, **{name: dict(efficiency(name, stats[0], stats[1:]),
                         windows=dict(zip(("W1", "W1a", "W1b"), stats, strict=True)))
                        for name, stats in rows.items()}}
    whole["costSensitivity"] = costs
    whole["D3TrackingDifferenceAvailable"] = estimate is not None
    output["historicalThresholds"] = THRESHOLDS
    output["decisions"] = {}
    for name in THRESHOLDS:
        alternatives = {code: row["sigmaRatios"][name] for code, row in alternate.items()}
        output["decisions"][name] = decision(name, whole[name],
            [output["W1a"][name], output["W1b"][name]], whole["C1"]["sigmaRatio"],
            alternatives, costs, output["W2"].get(name))
    return output


def simulate_h0():
    """Independent PCG64 simulation of the frozen F1/F2 false-pass rates."""
    import numpy as np

    seed, paths, one_segment_paths, batch = 715053, 10000, 1000, 512
    month, f1_days, floor, cap = 21, 756, 1260, 2520
    rng = np.random.default_rng(seed)
    reference = json.loads((STUDY / "power-results.json").read_text())

    def market(count, n, vol, garch):
        shocks = rng.standard_normal((n, count))
        variance = (vol / sqrt(252)) ** 2
        amplitudes = np.full_like(shocks, sqrt(variance))
        if garch:
            h = np.full(count, variance)
            for day in range(n):
                amplitudes[day] = np.sqrt(h)
                h = .02 * variance + (.90 + .08 * shocks[day] ** 2) * h
        return (.06 / 252 + amplitudes * shocks).T, amplitudes.T

    def portfolio(b, amplitudes, vol_ratio, rho, drift):
        shocks = rng.standard_normal(b.shape)
        beta = vol_ratio * rho
        if drift:
            innovations = rng.standard_normal(b.T.shape)
            state = np.zeros(b.shape[0])
            for day in range(b.shape[1]):
                state = .995 * state + sqrt(1 - .995 ** 2) * drift * innovations[day]
                innovations[day] = state
            beta = beta * (1 + innovations.T)
        s = beta * b + vol_ratio * sqrt(1 - rho ** 2) * amplitudes * shocks
        gross_b, gross_s = 1 + RF + b, 1 + RF + s
        nav_b = np.cumprod(gross_b.reshape(b.shape[0], -1, month), axis=2)
        nav_s = np.cumprod(gross_s.reshape(b.shape[0], -1, month), axis=2)
        combined = .7 * nav_b + .3 * nav_s
        tilt = np.empty_like(combined)
        tilt[:, :, 0] = combined[:, :, 0] - 1 - RF
        tilt[:, :, 1:] = combined[:, :, 1:] / combined[:, :, :-1] - 1 - RF
        return s, tilt.reshape(b.shape)

    def swings(b):
        size, n = b.shape
        paths_nav = np.cumprod(1 + RF + b, axis=1).T
        peak, valley = np.ones(size), np.ones(size)
        peak_day, valley_day, entry = (np.full(size, -1) for _ in range(3))
        bearish = np.zeros(size, dtype=bool)
        events = [[] for _ in range(size)]
        for day, nav in enumerate(paths_nav):
            high = ~bearish & (nav > peak)
            peak[high], peak_day[high] = nav[high], day
            low = bearish & (nav < valley)
            valley[low], valley_day[low] = nav[low], day
            confirmed = bearish & (nav >= 1.20 * valley)
            entered = ~bearish & (nav <= .80 * peak)
            for row in np.flatnonzero(confirmed):
                events[row].append((peak_day[row], entry[row], valley_day[row], day))
            bearish[confirmed], peak[confirmed], peak_day[confirmed] = False, nav[confirmed], day
            bearish[entered], entry[entered] = True, day
            valley[entered], valley_day[entered] = nav[entered], day
        for row in np.flatnonzero(bearish):
            events[row].append((peak_day[row], entry[row], valley_day[row], n))
        return events

    def slope(x, y, mask):
        n = mask.sum(axis=1).clip(min=1)
        sum_x = (x * mask).sum(axis=1)
        sum_y = (y * mask).sum(axis=1)
        with np.errstate(divide="ignore", invalid="ignore"):
            return ((x*y*mask).sum(axis=1) - sum_x*sum_y/n) / ((x*x*mask).sum(axis=1) - sum_x**2/n)

    def vol_ratio(x, y, mask):
        n = mask.sum(axis=1)
        xvar = (x*x*mask).sum(axis=1) - (x*mask).sum(axis=1)**2/n
        yvar = (y*y*mask).sum(axis=1) - (y*mask).sum(axis=1)**2/n
        return np.sqrt(xvar/yvar)

    def drawdown(nav):
        return np.min(nav / np.maximum(1, np.maximum.accumulate(nav, axis=1)) - 1, axis=1)

    def assess(b, amp, events, r, rho, drift):
        s, c = portfolio(b, amp, r, rho, drift)
        size = len(b)
        limit = np.full(size, cap)
        valid = np.zeros_like(b, dtype=bool)
        bear = valid.copy()
        omit = valid.copy()
        buckets = np.zeros(size, dtype=int)
        picked = []
        for row, episodes in enumerate(events):
            if len(episodes) >= 2 and episodes[1][3] < cap:
                limit[row] = max(floor, (episodes[1][3] // month + 1) * month)
            t = limit[row]
            valid[row, :t] = True
            count = 0
            for peak, entry, trough, confirmation in episodes:
                if confirmation < t:
                    bear[row, peak+1:trough+1] = True
                    picked.append((row, peak+1, trough+1))
                    count += 1
                elif entry < t:
                    omit[row, peak+1:t] = True
            buckets[row] = min(3, count)
        normal = valid & ~bear & ~omit
        row, start, end = np.asarray(picked, dtype=int).reshape(-1, 3).T

        def nav(values):
            daily = np.where(valid, 1 + RF + values, 1)
            return np.concatenate((np.ones((size, 1)), np.cumprod(daily, axis=1)), axis=1)

        def losses(values):
            return np.bincount(row, values[row, end] / values[row, start] - 1, minlength=size)

        passes = []
        for values, limits in [(s, [0, .80, .86, .91]), (c, [0, 1., 1., 1.])]:
            with np.errstate(divide="ignore", invalid="ignore"):
                beta_ratio = slope(b, values, bear) / slope(b, values, normal)
            beta = slope(b, values, valid)
            k = vol_ratio(values, b, valid)
            nav_s = nav(values)
            loss_s, loss_beta = losses(nav_s), losses(nav(b * beta[:, None]))
            with np.errstate(divide="ignore", invalid="ignore"):
                loss_ok = loss_s / loss_beta <= 1
            passes.append((buckets > 0) & (beta_ratio <= np.asarray(limits)[buckets]) &
                          loss_ok & (drawdown(nav_s) >= drawdown(nav(b*k[:, None]))))
        return buckets, passes[0], passes[0] & passes[1]

    def compare(success, n, old, n_old):
        if not n or not n_old or old is None:
            return dict(passes=int(success), N=int(n), p=None if not n else float(success/n),
                        frozenP=old, withinTolerance=None)
        p = success/n
        n_compare = min(n, n_old)
        pooled = (p+old)/2
        allowance = 3*sqrt(pooled*(1-pooled)/n_compare) + 1/n_compare
        return dict(passes=int(success), N=int(n), p=float(p), frozenP=old, comparisonN=int(n_compare),
                    tolerance=allowance, withinTolerance=bool(abs(p-old) <= allowance))

    f1, f2 = {}, {}
    for garch, model in [(False, "iid"), (True, "garch")]:
        for rho in (.65, .75, .9):
            count = np.zeros(2, dtype=int)
            key = f"H0vol_{model}_rho{rho}"
            for offset in range(0, paths, batch):
                b, amp = market(min(batch, paths-offset), f1_days, .25, garch)
                s, c = portfolio(b, amp, 1, rho, 0)
                sig_b = b.std(axis=1)
                sr, cr = s.std(axis=1)/sig_b, c.std(axis=1)/sig_b
                count += [(sr <= .85).sum(), ((cr <= .95) & (sr <= .96)).sum()]
            frozen = reference["forward"]["F1"]["validation_H0vol"][key]
            f1[key] = {candidate: compare(value, paths, frozen[candidate], paths)
                       for candidate, value in zip(("C1", "C2"), count, strict=True)}

        cells = [(f"H0dd_{model}_r{r}_rho{rho}", r, rho, .25, 0)
                 for r in (.75, .85) for rho in (.65, .75, .9)]
        cells += [(f"H0dd_{model}_sig20", .8, .85, .20, 0)]
        cells += [(f"H0tvb{drift}_{model}", .8, .85, .25, drift) for drift in (.15, .2, .25)]
        for key, r, rho, vol, drift in cells:
            counts = np.zeros((4, 3), dtype=int)
            for offset in range(0, paths, batch):
                b, amp = market(min(batch, paths-offset), cap, vol, garch)
                buckets, p1, p2 = assess(b, amp, swings(b), r, rho, drift)
                for k in range(4):
                    mask = buckets == k
                    counts[k] += (mask.sum(), (p1 & mask).sum(), (p2 & mask).sum())
            overall = counts.sum(axis=0)
            sampled = 0
            while sampled < one_segment_paths:
                b, amp = market(batch, cap, .20, garch)
                events = swings(b)
                chosen = [i for i, e in enumerate(events) if sum(event[3] < cap for event in e) == 1]
                chosen = chosen[:one_segment_paths-sampled]
                if not chosen:
                    continue
                _, p1, p2 = assess(b[chosen], amp[chosen], [events[i] for i in chosen], r, rho, drift)
                sampled += len(chosen)
                counts[1] += (len(chosen), p1.sum(), p2.sum())
            frozen = reference["forward"]["F2"]["validation_H0"][key]
            f2[key] = {}
            for col, candidate in enumerate(("C1", "C2"), start=1):
                row = dict(overall=compare(overall[col], overall[0], frozen[candidate]["overall"], paths))
                for k in range(1, 4):
                    row[f"b{k}"] = compare(counts[k, col], counts[k, 0], frozen[candidate][f"b{k}"],
                                           frozen[candidate][f"n{k}"])
                f2[key][candidate] = row
            print(f"H0 {key} done", flush=True)

    worst_f1 = {name: max(cell[name]["p"] for cell in f1.values()) for name in THRESHOLDS}
    worst_f2 = {name: {label: max(row[name][label]["p"] for row in f2.values()
                                if row[name][label]["p"] is not None)
                       for label in ("b1", "b2", "b3", "overall")} for name in THRESHOLDS}
    return dict(seed=seed, pathsPerCell=paths, extraOneSegmentPaths=one_segment_paths,
                f1=f1, f2=f2, worstF1=worst_f1, worstF2=worst_f2,
                passesIndependentCriterion=max(*worst_f1.values(),
                    *(value for row in worst_f2.values() for value in row.values())) <= .12)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--read-w2", action="store_true", help="Use only at the manager's authorized W2 reading")
    parser.add_argument("--output", type=Path, default=HERE / "results.json")
    parser.add_argument("--simulation", type=Path, help="Include independent H0 simulation JSON")
    parser.add_argument("--simulate-h0", action="store_true", help="Run independent H0 simulation (requires NumPy)")
    parser.add_argument("--power-replay", type=Path, help="Verify the output of the unchanged power.mjs replay")
    args = parser.parse_args()
    result = history(args.read_w2)
    if args.simulation:
        result["independentH0"] = json.loads(args.simulation.read_text())["independentH0"]
    if args.simulate_h0:
        result["independentH0"] = simulate_h0()
    if args.power_replay:
        frozen = (STUDY / "power-results.json").read_bytes()
        replay = args.power_replay.read_bytes()
        if frozen != replay:
            raise ValueError("Frozen power.mjs replay differs from power-results.json")
        result["frozenPowerReplay"] = dict(byteIdentical=True, sha256=sha256(replay).hexdigest())
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
