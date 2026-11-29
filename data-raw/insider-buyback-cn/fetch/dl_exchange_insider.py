"""沪深交易所「董监高持股变动」库全量下载（可断点续传）。

用途：L-054 董监高聚集买入 E1 的主表（含退市股）。见 SCOPE.md 第一节第 2 条、第八节第 2 条。

  上交所 COMMON_SSE_XXPL_CXJL_SSGSGFBDQK_S（query.sse.com.cn，每页 100 行）
  深交所 1801_cxda（www.szse.cn，每页固定 20 行）

做法：
- 按**变动日**的自然月分窗（2004-11 起至 2023-10），窗口终点不晚于 2023-10-31（factorlab cn 锁箱 2023-11-01 起，
  锁箱期的董监高记录也不下载）。分窗是为了让每个窗口内的排序在请求期间保持稳定、并能逐窗核对行数。
- 每页一个文件：raw/exchange_insider/{sse|szse}/YYYY-MM/pNNNN.json（先写 .tmp 再改名，已有文件跳过 = 断点续传）。
  窗口第 1 页里记的总行数 / 总页数写入同目录 _meta.json。
- 礼貌：同一站点两次请求之间 ≥ MIN_GAP 秒（默认 2.5）；失败按 10 / 30 / 90 / 270 / 600 秒退避重试；
  连续 12 次失败（或 403 / 429 / 返回 HTML）就停止并写 _blocked.json，不硬撑。
- 请求头只有通用 UA「Mozilla/5.0」和站点自己的 Referer，没有 cookie，没有任何个人信息。

用法：
  research-py/.venv/bin/python data-raw/insider-buyback-cn/fetch/dl_exchange_insider.py sse|szse [--gap 2.5]
进度日志：raw/exchange_insider/_log_{ex}.txt
"""
import datetime as dt
import json
import os
import subprocess
import sys
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "raw", "exchange_insider")
CUT = dt.date(2023, 10, 31)
FIRST = {"sse": dt.date(2004, 11, 1), "szse": dt.date(2004, 11, 1)}
UA = "Mozilla/5.0"
BACKOFF = [10, 30, 90, 270, 600]
MAX_CONSEC_FAIL = 12


class Blocked(Exception):
    pass


def months(a, b):
    yield dt.date(1990, 1, 1), a - dt.timedelta(days=1)  # 2004-11 以前合成一个窗口（预期为空或极少）
    y, m = a.year, a.month
    while dt.date(y, m, 1) <= b:
        s = dt.date(y, m, 1)
        e = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1))
        yield s, min(e, b)
        y, m = y + (m == 12), m % 12 + 1


def url_for(ex, s, e, page):
    if ex == "sse":
        p = {"isPagination": "true", "pageHelp.pageSize": "100", "pageHelp.pageNo": str(page),
             "pageHelp.beginPage": str(page), "pageHelp.cacheSize": "1", "pageHelp.endPage": str(page),
             "sqlId": "COMMON_SSE_XXPL_CXJL_SSGSGFBDQK_S", "COMPANY_CODE": "", "NAME": "",
             "BEGIN_DATE": s.isoformat(), "END_DATE": e.isoformat(), "BOARDTYPE": ""}
        return "https://query.sse.com.cn/commonQuery.do?" + urllib.parse.urlencode(p), "https://www.sse.com.cn/"
    p = {"SHOWTYPE": "JSON", "CATALOGID": "1801_cxda", "TABKEY": "tab1", "PAGENO": str(page),
         "txtStart": s.isoformat(), "txtEnd": e.isoformat()}
    return ("https://www.szse.cn/api/report/ShowReport/data?" + urllib.parse.urlencode(p),
            "https://www.szse.cn/disclosure/supervision/change/index.html")


def parse(ex, body):
    """返回 (rows, total_rows, page_count, page_size)。格式不对就抛异常。"""
    j = json.loads(body)
    if ex == "sse":
        ph = j["pageHelp"]
        rows = j["result"]
        return rows, int(ph["total"]), int(ph["pageCount"]), int(ph["pageSize"])
    t = j[0]
    m = t["metadata"]
    return t["data"], int(m["recordcount"]), int(m["pagecount"]), int(m["pagesize"])


class Client:
    def __init__(self, ex, gap, log):
        self.ex, self.gap, self.log = ex, gap, log
        self.last = 0.0
        self.consec_fail = 0
        self.n_req = 0

    def get(self, url, ref):
        k = 0
        while True:
            wait = self.gap - (time.time() - self.last)
            if wait > 0:
                time.sleep(wait)
            self.last = time.time()
            self.n_req += 1
            r = subprocess.run(["curl", "-sS", "--http1.1", "--compressed", "--max-time", "60", "-A", UA,
                                "-H", "Referer: " + ref, "-w", "\n__HTTP__%{http_code}", url],
                               capture_output=True, text=True)
            body, _, code = r.stdout.rpartition("\n__HTTP__")
            err = None
            if r.returncode != 0:
                err = f"curl rc={r.returncode} {r.stderr.strip()[:200]}"
            elif code in ("403", "429", "418"):
                err = f"http {code}"
            elif code != "200":
                err = f"http {code}"
            elif body.lstrip().startswith("<"):
                err = "html response (可能被拦截) " + body[:120].replace("\n", " ")
            else:
                try:
                    parse(self.ex, body)
                except Exception as e:  # noqa: BLE001
                    err = f"bad json: {e!r} {body[:120]!r}"
            if err is None:
                self.consec_fail = 0
                return body
            self.consec_fail += 1
            self.log(f"FAIL ({self.consec_fail} consecutive) {err} :: {url}")
            if self.consec_fail >= MAX_CONSEC_FAIL:
                raise Blocked(err)
            time.sleep(BACKOFF[min(k, len(BACKOFF) - 1)])
            k += 1


def write_atomic(path, text):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)


def main():
    ex = sys.argv[1]
    assert ex in ("sse", "szse")
    gap = float(sys.argv[sys.argv.index("--gap") + 1]) if "--gap" in sys.argv else 2.5
    assert gap >= 2.0, "≥ 2 秒 / 次"
    base = os.path.join(OUT, ex)
    os.makedirs(base, exist_ok=True)
    logf = open(os.path.join(OUT, f"_log_{ex}.txt"), "a", encoding="utf-8")

    def log(msg):
        line = f"{dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')} {msg}"
        print(line, flush=True)
        logf.write(line + "\n")
        logf.flush()

    cli = Client(ex, gap, log)
    log(f"start {ex} gap={gap}s")
    tot_rows = 0
    try:
        for s, e in months(FIRST[ex], CUT):
            tag = "pre" if s.year == 1990 else s.strftime("%Y-%m")
            d = os.path.join(base, tag)
            os.makedirs(d, exist_ok=True)
            mp = os.path.join(d, "_meta.json")
            meta = json.load(open(mp, encoding="utf-8")) if os.path.exists(mp) else None
            if meta and meta.get("complete"):
                tot_rows += meta["total"]
                continue
            p1 = os.path.join(d, "p0001.json")
            if not os.path.exists(p1):
                u, ref = url_for(ex, s, e, 1)
                body = cli.get(u, ref)
                write_atomic(p1, body)
            rows, total, pages, psize = parse(ex, open(p1, encoding="utf-8").read())
            if total == 0:
                pages = 0
            meta = {"exchange": ex, "start": s.isoformat(), "end": e.isoformat(), "total": total, "pages": pages,
                    "page_size": psize, "first_page_fetched_utc": meta.get("first_page_fetched_utc") if meta else
                    dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}
            write_atomic(mp, json.dumps(meta, ensure_ascii=False, indent=1))
            got = len(rows)
            for pg in range(2, pages + 1):
                pp = os.path.join(d, f"p{pg:04d}.json")
                if not os.path.exists(pp):
                    u, ref = url_for(ex, s, e, pg)
                    body = cli.get(u, ref)
                    r2, t2, _, _ = parse(ex, body)
                    if t2 != total:
                        log(f"WARN {s:%Y-%m} total changed {total} -> {t2} at page {pg}")
                    write_atomic(pp, body)
                got += len(parse(ex, open(pp, encoding="utf-8").read())[0])
            meta["rows_fetched"] = got
            meta["complete"] = got == total
            meta["completed_utc"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
            write_atomic(mp, json.dumps(meta, ensure_ascii=False, indent=1))
            tot_rows += total
            log(f"{ex} {tag} total={total} pages={pages} fetched={got} {'OK' if got == total else 'MISMATCH'} "
                f"cum_rows={tot_rows} requests={cli.n_req}")
    except Blocked as b:
        write_atomic(os.path.join(OUT, f"_blocked_{ex}.json"),
                     json.dumps({"exchange": ex, "utc": dt.datetime.now(dt.timezone.utc).isoformat(), "last_error": str(b),
                                 "requests_this_run": cli.n_req}, ensure_ascii=False, indent=1))
        log(f"STOP blocked: {b}")
        sys.exit(2)
    log(f"done {ex} rows={tot_rows} requests_this_run={cli.n_req}")


if __name__ == "__main__":
    main()
