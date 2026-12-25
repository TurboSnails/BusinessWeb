"""2027 paper observation only. Never send orders or fill missing dates."""
import json
from datetime import datetime
from zoneinfo import ZoneInfo
from math import isfinite
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATES = ("2027-02-01", "2027-02-02", "2027-02-03", "2027-02-04",
         "2027-02-15", "2027-02-16", "2027-02-17")
CODES = ("510300", "512100", "510500")


def evaluate(records, now):
    """Use two independent close quotes and separately verified cash/split events."""
    if now.tzinfo is None:
        raise ValueError("timestamp needs timezone")
    ready = now.astimezone(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m-%d %H:%M")
    required = [d for d in DATES if ready >= d+" 16:00"]
    if set(records) - set(required):
        raise ValueError("unexpected or not-yet-closed session")
    if not required or any(d not in records for d in required):
        return {"status":"pending", "missing":[d for d in required if d not in records]}
    wealth = {c:1. for c in CODES}
    previous = {}
    for d in required:
        row = records[d]
        if set(row) != set(CODES):
            raise ValueError(f"{d}: incomplete basket")
        for c in CODES:
            z = row[c]
            px, alt, dividend, split = [float(z[k]) for k in ("close", "check", "cash", "split")]
            if not all(map(isfinite, (px,alt,dividend,split))) or px <= 0 or px != alt or dividend < 0 or split <= 0:
                raise ValueError(f"{d} {c}: check quotes or corporate actions")
            if c in previous:
                ref = previous[c] / split - dividend
                if ref <= 0 or not .89 <= px/ref <= 1.11:
                    raise ValueError(f"{d} {c}: verify reference price")
                wealth[c] *= px/ref
            previous[c] = px
    if len(required) < len(DATES):
        return {"status":"pending", "through":required[-1]}
    out = {"status":"observed", "base":wealth[CODES[0]]-1}
    for c in CODES[1:]:
        out[c] = {str(fee):wealth[c]*((1-fee)/(1+fee))**2-wealth[CODES[0]] for fee in (.001,.002)}
    return out


if __name__ == "__main__":
    path = HERE/"observations-2027.json"
    data = json.loads(path.read_text()) if path.exists() else {}
    print(json.dumps(evaluate(data, datetime.now(ZoneInfo("Asia/Shanghai"))), indent=2))
