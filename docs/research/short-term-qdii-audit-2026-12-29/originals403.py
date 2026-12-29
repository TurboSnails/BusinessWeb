"""Cross-check the first dated list each year against the issuer's downloadable file."""
import base64
import gzip
import json
from hashlib import sha256

from capture403 import HERE, PAGE, PCF, URL, read

OUTPUT = HERE / "originals.json.gz"


def capture(records):
    import requests
    endpoint = URL.rsplit("/", 1)[0]+"/query/etfDownload"
    client = requests.Session()
    samples = {}
    dates = {min(day for day in records if day.startswith(str(y))) for y in range(2022, 2027)}
    dates.add("2023-05-08")  # Basket NAV divided by unit size lands at a rounding tie.
    for d in sorted(dates):
        data = records[d]["response"]["data"]
        form = {"fileName":data["fileName"], "year":data["year"], "fundCode":"513520"}
        res = client.post(endpoint, data=form, headers={"User-Agent":"Mozilla/5.0",
                          "Referer":PAGE}, timeout=20)
        res.raise_for_status()
        raw = res.content
        samples[d] = dict(form=form, url=endpoint, sha256=sha256(raw).hexdigest(),
                          encoded=base64.b64encode(raw).decode())
        print(d, form["fileName"], len(raw))
    OUTPUT.write_bytes(gzip.compress(json.dumps(samples, indent=1).encode(), mtime=0))


if __name__ == "__main__":
    capture(read(PCF)["records"])
