"""Read selected files from the Kraken split ZIP via standard HTTP ranges."""

import hashlib
import json
import subprocess
import sys
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent
URL = "https://assets.kraken.com/marketing/institutions/Kraken_OHLCVT_Full.zip.part0"
PART = 2097152000
SIZE = PART * 4 + 1157945626
TICKERS = ("USDT", "USDC", "DAI", "UST")


def fetch(work, start, count):
    parts = []
    while count:
        i, off = divmod(start, PART)
        n = min(count, PART - off, 16000000)
        out = work / f"part-{i}-{off}-{n}"
        if not out.exists() or out.stat().st_size != n:
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--max-time",
                    "150",
                    "--retry",
                    "3",
                    "--range",
                    f"{off}-{off + n - 1}",
                    "--max-filesize",
                    str(n),
                    URL + str(i),
                    "-o",
                    str(out),
                ],
                check=True,
            )
        assert out.stat().st_size == n
        parts.append(out.read_bytes())
        start += n
        count -= n
    return b"".join(parts)


def download(work, minutes=5):
    assert minutes in (1, 5)
    work.mkdir(exist_ok=True, parents=True)
    count = 1100000
    end = fetch(work, SIZE - count, count)

    def one(ticker):
        name = ticker + f"USD_{minutes}.csv"
        with tempfile.TemporaryFile() as fp:
            fp.seek(SIZE - count)
            fp.write(end)
            with zipfile.ZipFile(fp) as z:
                meta = z.getinfo(name)
                data = fetch(work, meta.header_offset, meta.compress_size + 256)
                fp.seek(meta.header_offset)
                fp.write(data)
                raw = z.read(name)
        (work / name).write_bytes(raw)
        print(name, len(raw), raw[:78], raw[-78:], flush=True)
        return {
            "name": name,
            "offset": meta.header_offset,
            "compressed": meta.compress_size,
            "crc32": f"{meta.CRC:08x}",
            "sha256": hashlib.sha256(raw).hexdigest(),
        }

    with ThreadPoolExecutor(3) as pool:
        result = list(pool.map(one, TICKERS))
    manifest = ROOT / ("sources.json" if minutes == 5 else "minutes.json")
    checks = {"url": URL + "{0..4}", "size": SIZE, "part": PART, "files": result}
    if manifest.exists():
        assert json.loads(manifest.read_text()) == checks
    else:
        manifest.write_text(json.dumps(checks, indent=2) + "\n")


if __name__ == "__main__":
    download(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 5)
