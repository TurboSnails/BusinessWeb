"""L-059 调研：由各 manifest 生成 data-raw/etf-flow-signal-cn/SOURCES.md 的汇总表（逐文件 SHA-256 在 manifest CSV 里）。
用法：python3 -I make_sources.py <repo root>
"""
import sys, os, csv, hashlib, json, gzip, datetime as D

ROOT = sys.argv[1]
BASE = os.path.join(ROOT, 'data-raw/etf-flow-signal-cn')
RAW = os.path.join(BASE, 'raw')

def sha(p):
    h = hashlib.sha256(); h.update(open(p, 'rb').read()); return h.hexdigest()

def man_summary(name):
    p = os.path.join(RAW, name)
    rows = list(csv.DictReader(open(p)))
    return p, rows

out = []
# SSE
p, rows = man_summary('manifest-sse.csv')
ok = [r for r in rows if r['rows'] != '0']
emp = [r for r in rows if r['rows'] == '0']
out.append(('上交所 ETF 规模（按日）', 'manifest-sse.csv', sha(p), len(rows), f"{len(ok)} 个有数据日，{len(emp)} 个空日（节假日）",
            ok[0]['file'][4:14], ok[-1]['file'][4:14], sum(int(r['rows']) for r in ok), min(r['fetched_utc'] for r in rows), max(r['fetched_utc'] for r in rows)))
# SZSE
p, rows = man_summary('manifest-szse.csv')
out.append(('深交所基金规模 ETF（按月区间）', 'manifest-szse.csv', sha(p), len(rows), '月度 xlsx', rows[0]['file'][5:12], rows[-1]['file'][5:12], '见 coverage.json', min(r['fetched_utc'] for r in rows), max(r['fetched_utc'] for r in rows)))
for name, lab in [('manifest-em-kline.csv', '东方财富日 K（不复权）'), ('manifest-sina-kline.csv', '新浪日 K（东财为空时）')]:
    pth = os.path.join(RAW, name)
    if not os.path.exists(pth):
        continue
    p, rows = man_summary(name)
    good = [r for r in rows if r['rows'] not in ('0', 'FAIL', '')]
    out.append((lab, name, sha(p), len(rows), f"{len(good)} 只有数据，{len(rows) - len(good)} 只为空或失败",
                min((r['first'] for r in good), default=''), max((r['last'] for r in good), default=''), sum(int(r['rows']) for r in good),
                min(r['fetched_utc'] for r in rows), max(r['fetched_utc'] for r in rows)))
# THS
for idx in ['a_etf_total_net_buy_flow_amount', 'broad_etf_total_net_buy_flow_amount']:
    f = os.path.join(RAW, 'ths', idx + '.json'); u = open(os.path.join(RAW, 'ths', idx + '.url')).read().split('\n')
    j = json.load(open(f)); tr = j['data']['time_range']
    ds = [D.datetime.fromtimestamp(int(t) + 8 * 3600, D.UTC).date().isoformat() for t in tr]
    out.append((f'同花顺 gateway {idx}', 'ths/' + idx + '.json', sha(f), 1, u[0], ds[0], ds[-1], len(ds), u[1], u[1]))
der = {}
for f in ['shares.csv.gz', 'flows.csv.gz', 'daily-agg.csv', 'coverage.json', 'build-summary.json', 'universe.json']:
    p = os.path.join(BASE, 'derived', f)
    if os.path.exists(p):
        der[f] = sha(p)
print('| 来源 | 清单 / 文件 | 清单 SHA-256 | 请求数 | 说明 | 起 | 止 | 行数 | 首次取数（UTC） | 末次取数（UTC） |')
print('|---|---|---|---:|---|---|---|---:|---|---|')
for r in out:
    print('| ' + ' | '.join(str(x) for x in r[:2]) + f' | `{r[2]}` | ' + ' | '.join(str(x) for x in r[3:]) + ' |')
print()
print('派生文件（data-raw/etf-flow-signal-cn/derived/）：')
for k, v in der.items():
    print(f'- `{k}`：`{v}`')
