#!/usr/bin/env python3
"""L-062 独立第二实现：把仓库里没有的两块原始数据整理成 inputs-extra.json。

  1. 红利低波全收益 H20269 全史：data-raw/lowvol-core-cn/raw/prereg/perf-H20269-20041128-20261128.json
     （L-053 于 2026-11-28 取数，只留本机；SHA-256 见 data-raw/lowvol-core-cn/SOURCES.md 第 204 行）。
  2. 17 个序列 2026-11 的日线（L-018 inputs.json 止于 2026-11-25，缺 11-26、11-27）：
     2026-11-29 从中证官网 perf 接口取，
     GET https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={code}&startDate=20261101&endDate=20261128
     请求只带普通浏览器 User-Agent 与 Referer: https://www.csindex.com.cn/，间隔 4 秒。

清洗与 L-056 主口径相同：剔除 tradeDate = 查询起始日的假行；close <= 0 的行丢弃。
用法：python3 -I build_extra.py <tail_raw_dir>   （tail_raw_dir 里是 perf-{code}-20261101-20261128.json）
rep.py 不依赖本脚本，只读它产出的 inputs-extra.json。
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
CODES = ['000300', '000922', 'H00300', 'H00905', 'H00852', 'H00016', 'H00922', 'H00986', 'H00987',
         'H00988', 'H00989', 'H00990', 'H00991', 'H00992', 'H00993', 'H00994', 'H00995']
LV_RAW = os.path.join(REPO, 'data-raw', 'lowvol-core-cn', 'raw', 'prereg', 'perf-H20269-20041128-20261128.json')
LV_SHA = '286a54710a1a684197c981ff0263a5a541ea101099cfc80742f16bcc0f4fef65'


def load(path, code, fake):
    raw = open(path, 'rb').read()
    rows = []
    for r in json.loads(raw)['data']:
        assert r['indexCode'] == code, (path, r['indexCode'])
        if r['tradeDate'] == fake or not (r['close'] and r['close'] > 0):
            continue
        d = r['tradeDate']
        rows.append([f'{d[:4]}-{d[4:6]}-{d[6:]}', r['close']])
    assert rows == sorted(rows) and len({d for d, _ in rows}) == len(rows)
    return rows, hashlib.sha256(raw).hexdigest()


def main():
    tail_dir = sys.argv[1]
    out = {'note': 'L-062 replication extra inputs; rows are [date, close]; see build_extra.py',
           'sources': {}, 'H20269': None, 'tail': {}}
    rows, sha = load(LV_RAW, 'H20269', '20041128')
    assert sha == LV_SHA, sha
    assert rows[0] == ['2005-12-30', 1000.0] and rows[-1][0] == '2026-11-27' and len(rows) == 5079
    out['H20269'] = rows
    out['sources']['H20269'] = {'file': os.path.relpath(LV_RAW, REPO), 'sha256': sha, 'rows': len(rows)}
    for code in CODES + ['H20269']:
        name = f'perf-{code}-20261101-20261128.json'
        rows, sha = load(os.path.join(tail_dir, name), code, '20261101')
        assert rows[0][0] == '2026-11-02' and rows[-1][0] == '2026-11-27' and len(rows) == 20, (code, rows[0], rows[-1], len(rows))
        out['tail'][code] = rows
        out['sources'][f'tail:{code}'] = {
            'url': f'https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={code}&startDate=20261101&endDate=20261128',
            'fetched': '2026-11-29', 'sha256': sha, 'rows': len(rows)}
    # 新取的 H20269 末段必须与 L-053 的全史文件逐日相同
    assert out['tail']['H20269'] == out['H20269'][-20:]
    with open(os.path.join(HERE, 'inputs-extra.json'), 'w') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print('ok', len(out['H20269']), {c: len(v) for c, v in out['tail'].items()})


if __name__ == '__main__':
    main()
