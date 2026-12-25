"""Compare website rows with the actual 511380 .ETF and XML files."""

import hashlib
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree

from pcf207 import CACHE, HERE, read, write


def decode(s):
    if b"<SSEPortfolioCompositionFile>" in s:
        tree = ElementTree.fromstring(s)
        assert tree.findtext("FundInstrumentID") == "511380"
        items = {
            c.findtext("InstrumentID"): [
                int(c.findtext("Quantity")),
                c.findtext("SubstitutionFlag"),
            ]
            for c in tree.findall("./ComponentList/Component")
        }
        return tree.findtext("TradingDay"), int(tree.findtext("RecordNumber")), items
    text = s.decode("gb18030")
    day = re.search(r"(?im)^TradingDay=(\d{8})", text)[1]
    n = int(re.search(r"(?im)^Recordnum=(\d+)", text)[1])
    items = {}
    for line in text.splitlines():
        if re.match(r"^\d{6}\s*\|", line):
            code, _, q, flag, *_ = line.split("|")
            items[code.strip()] = [int(q), flag.strip()]
    return day, n, items


def one(pair):
    d, r = pair
    f = r["file"]
    assert f.startswith("/jjcp/etf/files/511380/")
    p = CACHE / d[:4] / Path(f).name
    p.parent.mkdir(exist_ok=True)
    try:
        if not p.exists():
            p.write_bytes(
                subprocess.check_output(
                    [
                        "curl",
                        "-fsSL",
                        "--max-time",
                        "25",
                        "--retry",
                        "2",
                        "https://www.bosera.com" + f,
                    ]
                )
            )
        s = p.read_bytes()
        day, n, items = decode(s)
        assert day == d.replace("-", "") and n == len(items) == len(r["basket"])
        flags = {}
        for k, (q, flag) in items.items():
            assert r["basket"][k][0] == q
            flag = flag.strip()
            assert flags.setdefault(flag, r["basket"][k][1]) == r["basket"][k][1]
        return d, {"n": n, "sha256": hashlib.sha256(s).hexdigest(), "flags": flags}
    except (
        ValueError,
        OSError,
        subprocess.CalledProcessError,
        AssertionError,
        ElementTree.ParseError,
    ) as e:
        print(d, str(e)[:130], type(e).__name__, flush=True)
        return d, None


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        result = dict(
            pool.map(
                one, (read(HERE / "pcf.json.gz") | read(HERE / "extra.json.gz")).items()
            )
        )
    print("files", sum(bool(r) for r in result.values()))
    assert all(result.values()) and len(result) == 314
    write(HERE / "verified.json", result)
