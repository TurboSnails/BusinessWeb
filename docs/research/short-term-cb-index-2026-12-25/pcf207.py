"""Public creation and redemption lists, kept separate from signal selection."""

import hashlib
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-newcb-audit-2026-12-25"
sys.path.insert(0, str(PREV))
import market196 as m

read = m.read
write = m.write
CACHE = Path("/tmp/cbi207")
URL = "https://www.bosera.com/fund/etfList.do?fundCode=511380&queryDate="


def days():
    ds = sorted(
        set(read(m.OLD / "calendar.json") + read(m.OLD / "later_calendar.json"))
    )
    assert ds[-1] == "2026-11-27"
    return ds


def rolls(ds):
    return [
        i
        for i, d in enumerate(ds)
        if "2020-05" <= d[:7] <= "2026-11" and ds[i - 1][:7] != d[:7]
    ]


def download(d):
    path = CACHE / (d + ".html")
    if not path.exists():
        raw = subprocess.check_output(
            ["curl", "--retry", "2", "--max-time", "35", "-fsSL", URL + d]
        )
        parse(raw, d)
        path.write_bytes(raw)
    return path.read_bytes()


def parse(blob, d):
    s = blob.decode("utf8")
    y, mo, day = d.split("-")
    if f"{y}年{mo}月{day}日</td>" not in s:
        raise ValueError("date")
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", s, re.DOTALL)
    out = {}
    for row in rows:
        cols = [c.strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.DOTALL)]
        if len(cols) >= 6 and re.fullmatch("[0-9]{6}", cols[0]):
            code = cols[0]
            assert code not in out
            out[code] = [int(cols[2].replace(",", "") or 0), cols[3]]
    assert len(out) > 100
    link = re.search(r'href="([^"]+)"[^>]*>文件下载', s)
    return {
        "sha256": hashlib.sha256(blob).hexdigest(),
        "file": link[1] if link else None,
        "basket": out,
    }


def one(d):
    try:
        return d, parse(download(d), d)
    except (ValueError, OSError, subprocess.CalledProcessError, AssertionError) as e:
        print(d, repr(e), flush=True)
        return d, None


def main():
    CACHE.mkdir(exist_ok=True)
    ds = days()
    dates = [ds[i + offset] for i in rolls(ds) for offset in [-1, 0]]
    with ThreadPoolExecutor(3) as pool:
        out = dict(pool.map(one, dates))
    print(len(out), sum(bool(v) for v in out.values()))
    assert len(out) == 158 and all(out.values())
    write(HERE / "pcf.json.gz", out)


if __name__ == "__main__":
    main()
