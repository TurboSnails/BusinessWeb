// Minimal dependency-free xlsx reader (second implementation for L-055).
// Uses the system `unzip` to pull XML parts, then parses cells with regexes.
// Returns rows as Map<rowNumber, Map<colIndex0, value>> where value is a
// number (for numeric cells) or a string (shared/inline strings).
import { execFileSync } from 'node:child_process';

function part(file, name) {
  return execFileSync('unzip', ['-p', file, name], { maxBuffer: 1 << 30 }).toString('utf8');
}

function decode(s) {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&amp;/g, '&');
}

function sharedStrings(file) {
  let xml;
  try { xml = part(file, 'xl/sharedStrings.xml'); } catch { return []; }
  const out = [];
  for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const texts = [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => decode(t[1]));
    out.push(texts.join(''));
  }
  return out;
}

function colIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function readSheet(file, sheetName) {
  const wb = part(file, 'xl/workbook.xml');
  const sheetTag = [...wb.matchAll(/<sheet\s[^>]*>/g)].map((m) => m[0])
    .find((t) => (t.match(/name="([^"]*)"/) || [])[1] === sheetName);
  if (!sheetTag) throw new Error(`sheet ${sheetName} not found in ${file}`);
  const rid = sheetTag.match(/r:id="([^"]*)"/)[1];
  const rels = part(file, 'xl/_rels/workbook.xml.rels');
  const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0])
    .find((t) => (t.match(/Id="([^"]*)"/) || [])[1] === rid);
  let target = rel.match(/Target="([^"]*)"/)[1];
  target = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const ss = sharedStrings(file);
  const xml = part(file, target);
  const rows = new Map();
  for (const rm of xml.matchAll(/<row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = +rm[1].match(/r="(\d+)"/)[1];
    const cells = new Map();
    if (rm[2]) {
      for (const cm of rm[2].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1];
        const ref = attrs.match(/r="([A-Z]+\d+)"/)[1];
        const t = (attrs.match(/\st="([^"]*)"/) || [])[1];
        const body = cm[2] || '';
        let v = null;
        if (t === 'inlineStr') {
          const tt = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => decode(x[1]));
          v = tt.join('');
        } else {
          const vm = body.match(/<v>([\s\S]*?)<\/v>/);
          if (vm) {
            if (t === 's') v = ss[+vm[1]];
            else if (t === 'str' || t === 'e') v = decode(vm[1]);
            else if (t === 'b') v = vm[1] === '1';
            else v = Number(vm[1]);
          }
        }
        if (v !== null && v !== '') cells.set(colIndex(ref), v);
      }
    }
    rows.set(r, cells);
  }
  return rows;
}

// Excel serial (1900 system) -> 'YYYY-MM'
export function serialToYm(serial) {
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
