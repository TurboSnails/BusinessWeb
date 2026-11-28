// L-057 前推记录的冻结窗口摘录：从冻结快照（data-raw/erp-timing-cn/raw/，本机留存、不入库）抽出月末值，
// 写成可入库的 frozen-window.json，供 GitHub Actions 上的写入脚本使用（PREREG 第九节 (b)：此前的值一律取冻结快照，不重新下载历史）。
// 只做抽取，不做任何计算；源文件 SHA-256 必须与 data-raw/erp-timing-cn/SOURCES.md 登记值一致，否则拒绝生成。
//
// 用法：node scripts/research/erp-forward/build-frozen-window.mjs [--check]
//   --check：不写文件，只验证已入库的 frozen-window.json 与本机快照重新抽取的结果逐字节一致。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const RAW = join(ROOT, 'data-raw/erp-timing-cn/raw');
const OUT = join(ROOT, 'scripts/research/erp-forward/frozen-window.json');

// SOURCES.md 登记的 SHA-256（PREREG 冻结 3906a52a 时的输入快照）
export const EXPECTED = {
  'lg_pe_csi300.json': '34241a334298a9e601dcffc81b43f527bd76ca901f8345f8e4d3ee0ceea4a28f',
  'em_bond_10y.json': '7a110108b52a08e87d61b2ff938c31794262ddd35ab5a9d822cfa4d65d8874c8',
  'csindex_pe_000300.json': 'a513349796ea8778ba8b90d5d3d79397ad73a05f8422476f40caef451d726f6b',
  'sina_money_supply.json': '9ca6ec4b8356e114b9ae08714c9cac2ec2c421198e9b50427f1b00a2b9b880f1',
};
// DATA.md 第 5 节：M1 三个不一致月份的定值
const M1_FIX = { '2018-06': 6.6, '2019-02': 2.0, '2022-12': 3.7 };

const ym = (d) => d.slice(0, 7);

export function buildFrozenWindow(rawDir = RAW) {
  const load = (name) => {
    const buf = readFileSync(join(rawDir, name));
    const sha = createHash('sha256').update(buf).digest('hex');
    if (sha !== EXPECTED[name]) throw new Error(`${name} 的 SHA-256 ${sha} 与 SOURCES.md 登记值不符，拒绝生成`);
    return JSON.parse(buf.toString('utf8'));
  };
  const lg = load('lg_pe_csi300.json');
  const iPE = lg.columns.indexOf('滚动市盈率');
  const lgRows = lg.rows.map((r) => [ym(r[0]), r[0].slice(0, 10), +r[iPE]]).sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const em = load('em_bond_10y.json');
  const iY = em.columns.indexOf('中国国债收益率10年');
  const y10 = new Map();
  for (const r of [...em.rows].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (r[iY] != null && Number.isFinite(+r[iY])) y10.set(ym(r[0]), [ym(r[0]), r[0].slice(0, 10), +r[iY]]); // 当月最后一个有值日
  }

  const cs = load('csindex_pe_000300.json');
  const csm = new Map();
  for (const r of cs.rows) if (r.peg != null && +r.peg > 0) csm.set(ym(r.date), [ym(r.date), r.date, +r.peg]); // 当月最后一个有值交易日

  const sina = load('sina_money_supply.json');
  const iM1 = sina.columns.indexOf('货币(狭义货币M1)同比增长');
  const iM2 = sina.columns.indexOf('货币和准货币（广义货币M2）同比增长');
  const money = [];
  for (const r of sina.rows) {
    const [y, mo] = r[0].split('.'); const k = `${y}-${String(+mo).padStart(2, '0')}`;
    if (k < '2015-01' || r[iM1] == null || r[iM2] == null) continue;
    money.push([k, M1_FIX[k] ?? +r[iM1], +r[iM2]]);
  }
  money.sort((a, b) => (a[0] < b[0] ? -1 : 1));

  return {
    note: 'L-057 前推记录用的冻结快照月末摘录（只抽取，不计算）。lg = 乐咕沪深300滚动PE（[月, 日期, PE]）；y10 = 东财10年国债当月最后一个有值日；'
      + 'csindex300 = 中证官网 peg 当月最后一个有值交易日；money = 新浪 M1/M2 同比（2015 起，M1 三个月定值已替换）。'
      + '2026-11 的行是 2026-11-27 的值，不是月末（月末 2026-11-30 在快照之后）；按 CLARIFY-2，前推 z 窗口与首行 prev_tier 直接用这个值。',
    prereg: 'docs/research/erp-timing-cn-2026-11-28/PREREG.md @ 3906a52a',
    sources_sha256: EXPECTED,
    partial_months: ['2026-11'],
    lg: lgRows,
    y10: [...y10.values()],
    csindex300: [...csm.values()],
    money,
  };
}

export const serialize = (obj) => `${JSON.stringify(obj, null, 0).replace(/\],\[/g, '],\n[')}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = serialize(buildFrozenWindow());
  if (process.argv.includes('--check')) {
    const cur = readFileSync(OUT, 'utf8');
    if (cur !== text) { console.error('frozen-window.json 与快照重新抽取的结果不一致'); process.exit(1); }
    console.log('frozen-window.json 与冻结快照一致');
  } else {
    writeFileSync(OUT, text);
    console.log(`已写入 ${OUT}`);
  }
}
