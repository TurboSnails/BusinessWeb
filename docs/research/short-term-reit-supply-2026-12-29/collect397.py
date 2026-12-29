"""Optional source refresh. Only date/title identifiers and PDF hashes are retained."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import gzip, io, json, logging, re, subprocess, time

HERE = Path(__file__).resolve().parent
PANEL = HERE.parent / "short-term-reit-2026-12-27/panel.json.gz"
CACHE = HERE / ".working"
END = "2026-11-27"
TITLE = re.compile("解.{0,3}限|解锁|解除锁定|限售.*流通|限售.*上市|限售.*到期|解禁|锁定期届满")
INDEX = "https://api.fund.eastmoney.com/f10/JJGG?fundcode={}&pageIndex={}&pageSize=100&type=0"
PDF = "https://pdf.dfcfw.com/pdf/H2_{}_1.pdf"


def fetch(url, out):
    f = CACHE/out
    if not f.exists():
        time.sleep(.35)
        raw = subprocess.check_output(["curl", "-fsSL", "--compressed", "-e", "https://fundf10.eastmoney.com/",
                                       "--max-time","25","--retry","2",url])
        f.write_bytes(raw)
    return f.read_bytes()


def index(c):
    docs, publish = [], set()
    p = 1
    while True:
        obj = json.loads(fetch(INDEX.format(c,p), f"{c}-{p}"))
        assert obj["ErrCode"] == 0
        for row in obj["Data"] or []:
            publish.add(row["ID"])
            if row["PUBLISHDATEDesc"] <= END and TITLE.search(row["TITLE"]):
                docs.append(dict(code=c, pub=row["PUBLISHDATEDesc"], title=row["TITLE"], id=row["ID"]))
        if p*100 >= obj["TotalCount"]:
            break
        p += 1
    assert len(publish) == obj["TotalCount"], (c, len(publish), obj["TotalCount"])
    return dict(code=c, total=len(publish), docs=docs)


def pdf(r):
    from pypdf import PdfReader
    try:
        b = fetch(PDF.format(r["id"]), r["id"]+".pdf")
        r["sha256"] = sha256(b).hexdigest()
        text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(b)).pages) if b.startswith(b"%PDF") else b.decode()
        (CACHE/(r["id"]+".txt")).write_text(re.sub(r"\s","",text))
    except Exception as exc:
        r["error"] = str(exc)
    return r


def main():
    CACHE.mkdir(exist_ok=True)
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    names = json.loads(gzip.decompress(PANEL.read_bytes()))["names"]
    with ThreadPoolExecutor(6) as pool:
        listing = list(pool.map(index,names))
        docs = [r for obj in listing for r in obj["docs"]]
        print("documents",len(docs),flush=True)
        data = dict(counts={e["code"]:e["total"] for e in listing}, docs=docs)
        (CACHE/"index.json").write_text(json.dumps(data,ensure_ascii=False))
        data["docs"] = list(pool.map(pdf, docs))
    (HERE/"sources.json.gz").write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False).encode(),mtime=0))


if __name__ == "__main__":
    main()
