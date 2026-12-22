import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import test from 'node:test'
import { MAX_WEBP_BYTES, chineseNameMatches, chooseEntity, duplicateGroups, englishNameMatches, iconKey, iconList, isFreeSquareLogo, isRefusal, largestIcoFrame, normalizeTicker, parseIconLinks, parseManifestIcons, pickSite, siteDomain, sniffImage } from './company-icons.mjs'

test('文件名：纳指与中概归入美股，港股补足五位；维基数据代码统一写法', () => {
  assert.deepEqual([iconKey('adr', 'TSM'), iconKey('ndx', 'crwv'), iconKey('hk', '700')], ['us-TSM', 'us-CRWV', 'hk-00700'])
  assert.deepEqual([normalizeTicker('us', 'BRK/B'), normalizeTicker('hk', '5'), normalizeTicker('cn', '600519.SS')], ['BRK.B', '00005', '600519'])
})

test('名称核对', () => {
  assert.ok(englishNameMatches('Apple Inc.', 'Apple'))
  assert.ok(englishNameMatches("LOWE'S COMPANIES INC", 'Lowe’s'))
  assert.ok(!englishNameMatches('VISA INC.', 'Vista Oil'))
  assert.ok(!englishNameMatches('The Holding Company', 'The Group'))
  assert.ok(chineseNameMatches('贵州茅台', '贵州茅台酒股份有限公司'))
  assert.ok(!chineseNameMatches('中国移动', '中国石油'))
})

test('排除已结束的上市记录、已解散公司与名称不符的条目', () => {
  const sec = { cik: 7, name: 'Tapestry, Inc.' }
  const good = { c: 'Q1', w: 'https://www.tapestry.com/', en: 'Tapestry' }
  assert.equal(chooseEntity({ n: '泰佩思琦' }, [{ ...good }, { c: 'Q2', w: 'https://old.com/', en: 'Tapestry Old', end: '2001' }], sec).site, good.w)
  assert.match(chooseEntity({ n: '泰佩思琦' }, [{ c: 'Q2', w: 'https://old.com/', en: 'Tapestry', diss: '2001' }], sec).reason, /已结束/)
  assert.match(chooseEntity({ n: '泰佩思琦' }, [{ c: 'Q3', w: 'https://else.com/', en: 'Else' }], sec).reason, /名称对不上/)
  assert.equal(chooseEntity({ n: '改名后' }, [{ c: 'Q4', w: 'https://x.com/', en: 'Coach', cik: '0000000007' }], sec).entity, 'Q4')
  assert.match(chooseEntity({ n: '泰佩思琦' }, [good, { ...good, w: 'https://coach.com/' }], sec).reason, /多个网址/)
})

test('同品牌多个地区站取主站，不同品牌不收', () => {
  assert.equal(pickSite(['https://de.delta.com/', 'https://www.delta.com/', 'https://delta.co.jp/']), 'https://www.delta.com/')
  assert.equal(pickSite(['https://www.uhc.com/', 'https://www.unitedhealthgroup.com/']), null)
  assert.equal(pickSite(['javascript:alert(1)']), null)
  assert.equal(siteDomain('energy.coscoshipping.com.cn'), 'coscoshipping.com.cn')
})

test('网页与 manifest 的图标解析：苹果图标优先，小图与遮罩图标不要', () => {
  const { icons, manifest } = parseIconLinks(`<link rel="icon" sizes="32x32" href="/s.png"><link rel=icon sizes=48x48 href=/m.png><link rel=icon sizes=192x192 href=/b.png>
    <link href='/t.png?a=1&amp;b=2' rel='apple-touch-icon'><link rel="mask-icon" href="/m.svg"><link rel="manifest" href="/site.webmanifest"><link rel="stylesheet" href="/icon.css">`, 'https://a.com/x/')
  assert.deepEqual(icons.sort((a, b) => b.score - a.score).map(i => i.url), ['https://a.com/t.png?a=1&b=2', 'https://a.com/b.png', 'https://a.com/m.png'])
  assert.equal(manifest, 'https://a.com/site.webmanifest')
  assert.deepEqual(parseManifestIcons('{"icons":[{"src":"a.png","sizes":"32x32"},{"src":"b.png","sizes":"512x512"},{"src":"c.png","sizes":"512x512","purpose":"monochrome"}]}', 'https://a.com/m/x').map(i => i.url), ['https://a.com/m/b.png'])
  assert.deepEqual(parseManifestIcons('<html>', 'https://a.com/'), [])
})

test('按文件头认格式；拒绝自动访问的回应能识别', () => {
  assert.equal(sniffImage(Buffer.from('<!doctype html><html><svg></svg></html>')), null)
  assert.equal(sniffImage(Buffer.from('<?xml version="1.0"?><svg xmlns="x"></svg>')), 'svg')
  assert.equal(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), 'png')
  assert.ok(isRefusal(403) && isRefusal(200, '<title>Just a moment...</title>'))
  assert.ok(!isRefusal(200, '<title>Apple</title>') && !isRefusal(404))
})

test('ico 只留最大的一张', () => {
  const entry = (size, bytes, offset) => { const b = Buffer.alloc(16); b[0] = b[1] = size; b.writeUInt16LE(32, 6); b.writeUInt32LE(bytes, 8); b.writeUInt32LE(offset, 12); return b }
  const ico = Buffer.concat([Buffer.from([0, 0, 1, 0, 2, 0]), entry(16, 2, 38), entry(48, 3, 40), Buffer.from('aabbb')])
  const out = largestIcoFrame(ico)
  assert.deepEqual([out.readUInt16LE(4), out[6], out.readUInt32LE(18), out.subarray(22).toString()], [1, 48, 22, 'bbb'])
  assert.equal(largestIcoFrame(Buffer.from('x')).toString(), 'x')
})

test('共享资源只收公有领域或 CC0 的方形标志', () => {
  const info = (license, width, height, mime = 'image/svg+xml') => ({ width, height, mime, extmetadata: { LicenseShortName: { value: license } } })
  assert.ok(isFreeSquareLogo(info('Public domain', 100, 100)) && isFreeSquareLogo(info('CC0', 150, 100)))
  assert.ok(!isFreeSquareLogo(info('Public domain', 189, 100)) && isFreeSquareLogo(info('Public domain', 189, 100), 2))
  assert.ok(!isFreeSquareLogo(info('CC BY-SA 4.0', 100, 100)) && !isFreeSquareLogo(info('Public domain', 300, 100)))
  assert.ok(!isFreeSquareLogo(info('Public domain', 40, 40, 'image/png')) && !isFreeSquareLogo(undefined))
})

test('不同官网的同一张图算重复，同一官网不算', () => {
  const [a, b] = [Array(192).fill(3), Array(192).fill(12)]
  assert.equal(duplicateGroups([{ hash: a, domain: 'x.com' }, { hash: a, domain: 'y.com' }, { hash: b, domain: 'z.com' }]).length, 1)
  assert.equal(duplicateGroups([{ hash: a, domain: 'x.com' }, { hash: a, domain: 'x.com' }]).length, 0)
})

test('清单、文件、来源记录一一对应，且都是 8KB 以内的 webp', () => {
  const list = JSON.parse(readFileSync('src/data/companyIcons.json', 'utf8'))
  const files = readdirSync('public/company-icons').filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5)).sort()
  const { icons, rejected } = JSON.parse(readFileSync('data-raw/company-icons-sources.json', 'utf8'))
  assert.deepEqual(list, iconList(files))
  assert.deepEqual(Object.keys(icons).sort(), files)
  assert.deepEqual(files.filter(k => rejected[k]), [])
  for (const k of files) {
    const file = `public/company-icons/${k}.webp`
    assert.ok(existsSync(file) && statSync(file).size <= MAX_WEBP_BYTES, k)
    const head = readFileSync(file).subarray(0, 12).toString('latin1')
    assert.ok(head.startsWith('RIFF') && head.endsWith('WEBP'), k)
    assert.ok(/^https?:\/\//.test(icons[k].icon ?? '') || icons[k].note, k)
  }
})
