"""Test whether turnover per reported bar unit is consistent with face units."""

import json
import subprocess

from fetch199 import CACHE, HERE, START

SYMBOLS = ["sh113710", "sz127116", "sh111026", "sz123282"]
URL = "https://qt.gtimg.cn/q=" + ",".join(SYMBOLS)


def capture():
    f = CACHE.parent / "units.txt"
    if not f.exists():
        f.write_bytes(
            subprocess.check_output(
                ["curl", "-fsSL", "--compressed", "--max-time", "20", URL]
            )
        )
    out = {}
    for line in f.read_bytes().decode("gb18030").splitlines():
        fields = line.split("~")
        symbol = line[2:10]
        assert symbol in SYMBOLS
        d = fields[30]
        stamp = d[:4] + "-" + d[4:6] + "-" + d[6:8]
        v = {
            "date": stamp,
            "price": float(fields[3]),
            "lo": float(fields[34]),
            "hi": float(fields[33]),
            "volume": float(fields[36]),
            "cash": float(fields[35].split("/")[-1]),
            "bars": {},
        }
        assert stamp == "2026-12-25"
        for m in START:
            p = CACHE / (symbol + "_" + str(m) + ".json")
            v["bars"][str(m)] = [
                float(r["volume"])
                for r in json.loads(p.read_bytes())
                if r["day"].startswith(stamp)
            ]
        out[symbol[2:]] = v
    assert len(out) == 4
    (HERE / "units.json").write_text(json.dumps(out, indent=2) + "\n")


def validate():
    out = {}
    for k, v in json.loads((HERE / "units.json").read_text()).items():
        assert v["lo"] <= v["cash"] / v["volume"] / 10 <= v["hi"]
        for m, rows in v["bars"].items():
            avg = v["cash"] / sum(rows) / (10 if k.startswith("11") else 1)
            out[(k, m)] = v["lo"] <= avg <= v["hi"]
    return out


if __name__ == "__main__":
    if not (HERE / "units.json").exists():
        capture()
    print(validate())
