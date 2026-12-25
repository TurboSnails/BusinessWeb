import json
import re
import time
from concurrent.futures import ThreadPoolExecutor

from fetch213 import universe, urls
from source213 import CACHE, END, get


def notes(k):
    x = json.loads(get(urls(k)["notes"], k + "-notes"))
    assert len(x["Data"] or []) == x["TotalCount"]
    return [
        [n["PUBLISHDATEDesc"], n["ID"], n["TITLE"]]
        for n in x["Data"] or []
        if n["PUBLISHDATEDesc"] >= "2012"
        and n["PUBLISHDATEDesc"] <= END
        and re.search("分红|利润分配|收益分配", n["TITLE"])
        and "公告" in n["TITLE"]
        and not re.search("取消|更正|提示|修改|调整分红|调整收益分配", n["TITLE"])
    ]


def doc(key):
    if not (CACHE / (key + ".pdf")).exists():
        time.sleep(0.45)
    return get("https://pdf.dfcfw.com/pdf/H2_" + key + "_1.pdf", key + ".pdf")


if __name__ == "__main__":
    ids = sorted({i for k in universe() for d, i, _ in notes(k)})
    print(len(ids))
    with ThreadPoolExecutor(6) as pool:
        jobs = {i: pool.submit(doc, i) for i in ids}
        for j, (i, f) in enumerate(jobs.items()):
            if f.exception():
                print(i, str(f.exception())[:90])
            if j % 50 == 0:
                print(j)
