"""Capture TWSE prices, flows and corporate actions. Reuse throttled L-318 client."""

from pathlib import Path
import sys
from datetime import date, timedelta

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.with_name("short-term-tw-replica-2026-12-27")))
import pull318 as client

client.SOURCES.update(
    alt=client.SOURCES["cal"].replace("0050", "2330"),
    action="rwd/zh/exRight/TWT49U?startDate={d}&endDate={end}&response=json",
)
for m in range(1, 7):
    end = date(2025, m + 1, 1) - timedelta(days=1)
    client.SOURCES[f"adj{m}"] = client.SOURCES["action"].replace(
        "{end}", f"{end:%Y%m%d}"
    )


def calendar(read):
    days = []
    for m in range(1, 7):
        d = f"2025{m:02}01"
        z = read("cal", d)
        assert "0050" in z["title"]
        rows = [r[0] for r in z["data"]]
        if m == 6:
            a = read("alt", d)
            assert "2330" in a["title"]
            full = [r[0] for r in a["data"]]
            assert set(full) - set(rows) == {
                f"114/06/{j}" for j in (11, 12, 13, 16, 17)
            } and set(rows) <= set(full)
            rows = full
        assert all(k.startswith(f"114/{m:02}/") for k in rows)
        days.extend("2025" + k[4:6] + k[-2:] for k in rows)
    assert sorted(set(days)) == days and len(days) == 116
    return days


def collect(cache):
    cache.mkdir(parents=True, exist_ok=True)
    days = calendar(lambda k, d: client.get(cache, k, d))
    missing = []
    for k, d in [(k, d) for d in days for k in ["p", "f"]] + [
        (f"adj{m}", f"2025{m:02}01") for m in range(1, 7)
    ]:
        try:
            client.get(cache, k, d)
        except RuntimeError:
            missing.append((k, d))
    if missing:
        raise RuntimeError(missing)


if __name__ == "__main__":
    collect(Path(sys.argv[1]))
