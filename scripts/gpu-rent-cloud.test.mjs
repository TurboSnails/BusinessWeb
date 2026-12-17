import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import test from 'node:test'

import * as aws from './lib/gpu-rent/sources/aws.mjs'
import * as azure from './lib/gpu-rent/sources/azure.mjs'
import * as gcp from './lib/gpu-rent/sources/gcp.mjs'
import * as tpu from './lib/gpu-rent/sources/gcp-tpu.mjs'
import * as oci from './lib/gpu-rent/sources/oci.mjs'

const NOW = '2026-12-07T08:00:00Z'
const fixture = async name => readFile(new URL(`./fixtures/gpu-rent/cloud/${name}`, import.meta.url), 'utf8')
const jsonFixture = async name => JSON.parse(await fixture(name))
const byId = result => new Map(result.series.map(item => [item.id, item]))

test('Azure maps exact SKUs and excludes Windows, Low Priority, reservations and other H100 shapes', async () => {
  const result = azure.parse(await jsonFixture('azure.json'), { now: NOW })
  const items = byId(result)
  // H200、GB200 的 Spot 计价与按需相同 → 不出 Spot 序列；H100 的 Spot 有折扣 → 保留
  assert.equal(result.series.length, 4)
  assert.equal(items.has('azure:H200:SXM:spot:eastus2'), false)
  assert.equal(items.has('azure:GB200:-:spot:eastus'), false)
  assert.equal(items.get('azure:H100:SXM:on_demand:eastus').value, 12.29)
  assert.equal(items.get('azure:H100:SXM:spot:eastus').value, 2.2712)
  assert.equal(items.get('azure:H200:SXM:on_demand:eastus2').value, 10.6)
  assert.equal(items.get('azure:GB200:-:on_demand:eastus').value, 27.04)
  assert.equal(items.get('azure:GB200:-:on_demand:eastus').sourcePrice, 108.16)
  assert.equal(items.get('azure:GB200:-:on_demand:eastus').acceleratorCount, 4)
  assert.ok([...items.values()].every(item => item.sourcePrice !== 102.736 && item.sourcePrice !== 19.664 && item.sourcePrice !== 551221))
  const missing = await jsonFixture('azure.json')
  missing.Items = missing.Items.filter(item => item.armSkuName !== 'Standard_ND96isr_H100_v5' || item.meterName !== 'ND96isrH100v5' || item.type !== 'Consumption')
  assert.throws(() => azure.parse(missing, { now: NOW }), /expected 1 meter, got 0/)
})

test('OCI uses exact part numbers, keeps per-GPU pricing and excludes software and special deployment products', async () => {
  const result = oci.parse(await jsonFixture('oci.json'), { now: NOW })
  const items = byId(result)
  assert.equal(result.series.length, 6)
  assert.deepEqual(Object.fromEntries([...items].map(([id, item]) => [id, item.value])), {
    'oci:H100:-:on_demand:-': 10,
    'oci:H200:-:on_demand:-': 10,
    'oci:B200:-:on_demand:-': 14,
    'oci:B300:-:on_demand:-': 15,
    'oci:GB200:-:on_demand:-': 16,
    'oci:GB300:-:on_demand:-': 18,
  })
  assert.ok([...items.values()].every(item => item.acceleratorCount === 1 && item.sourceUnit === 'gpu_hour'))
  assert.ok([...items.values()].every(item => ![1, 2.5, 3.5, 99].includes(item.sourcePrice)))
  assert.equal(result.sourceAsOf, '2026-12-03T13:46:57.303Z')
  assert.throws(() => oci.parse({ items: [] }, { now: NOW }), /expected 1 product, got 0/)
})

test('AWS filters products and terms, divides eight-GPU instances and de-duplicates p5e/p5en safely', async () => {
  const raw = await jsonFixture('aws.json')
  const result = aws.parse(raw, { now: NOW })
  const items = byId(result)
  assert.equal(result.series.length, 4)
  assert.equal(items.size, 4)
  assert.equal(items.get('aws:H100:SXM:on_demand:us-east-1').value, 6.88)
  assert.equal(items.get('aws:H200:SXM:on_demand:us-east-1').value, 7.912)
  assert.equal(items.get('aws:B200:-:on_demand:us-east-1').value, 14.2416)
  assert.equal(items.get('aws:B300:-:on_demand:us-east-1').value, 17.802)
  assert.ok([...items.values()].every(item => item.value > 0 && item.sourceUnit === 'instance_hour'))
  const streamed = await aws.parseAwsStream(Readable.from([Buffer.from(JSON.stringify(raw))]), { now: NOW })
  assert.deepEqual(streamed, result)
  delete raw.products.P5ELINUX
  assert.equal(aws.parse(raw, { now: NOW }).series.length, 4)
  raw.products.P6B200LINUX.attributes.tenancy = 'Dedicated'
  assert.throws(() => aws.parse(raw, { now: NOW }), /p6-b200\.48xlarge: expected 1 eligible product, got 0/)
})

test('AWS rejects a p5e/p5en collision rather than overwriting a different price', async () => {
  const raw = await jsonFixture('aws.json')
  raw.terms.OnDemand.P5ENLINUX.P5ENTERM.priceDimensions.P5ENDIM.pricePerUnit.USD = '70.00'
  assert.throws(() => aws.parse(raw, { now: NOW }), /prices differ/)
})

test('GCP maps semantic columns, skips A4 N/A on-demand and does not confuse A3 Mega with A3 High', async () => {
  const result = gcp.parse(await fixture('gcp.html'), { now: NOW })
  const items = byId(result)
  assert.equal(result.series.length, 11)
  assert.equal(items.get('gcp:H100:SXM:on_demand:us-central1').value, 11.0613)
  assert.equal(items.get('gcp:H100:SXM:on_demand:us-central1').sourcePrice, 88.490000119)
  assert.equal(items.get('gcp:H200:SXM:spot:us-central1').value, 6.3589)
  assert.equal(items.has('gcp:B200:-:on_demand:us-central1'), false)
  assert.equal(items.get('gcp:B200:-:dws_flex_start:us-central1').value, 8.055)
  assert.equal(items.get('gcp:B200:-:spot:us-central1').value, 5.4496)
})

test('GCP returns an error status when the table structure changes', async () => {
  const html = (await fixture('gcp.html')).replace('Current Spot pricing (USD)', 'Spot amount')
  assert.throws(() => gcp.parse(html, { now: NOW }), /target table/)
  const result = await gcp.collect({ now: NOW, fetch: async () => ({ ok: true, text: async () => html }) })
  assert.equal(result.status, 'error')
  assert.equal(result.series.length, 0)
})

test('GCP TPU expands rowspans, selects fixed regions and preserves chip-hour units', async () => {
  const oldHtml = await fixture('gcp-tpu.html')
  const result = tpu.parse(oldHtml, { now: NOW })
  const items = byId(result)
  assert.equal(result.series.length, 4)
  assert.equal(items.get('gcp-tpu:TPU_v7:-:on_demand:us-central1').value, 12)
  assert.equal(items.get('gcp-tpu:TPU_v6e:-:on_demand:us-east5').value, 2.7)
  assert.equal(items.get('gcp-tpu:TPU_v5p:-:on_demand:us-east5').value, 4.2)
  assert.equal(items.get('gcp-tpu:TPU_v5e:-:on_demand:us-central1').value, 1.2)
  assert.ok([...items.values()].every(item => item.unit === 'chip_hour' && item.acceleratorCount === 1 && item.sourceUnit === 'chip_hour'))

  // New official header: first column "Cloud TPU Version" → "TPU Version"
  const newHtml = oldHtml.replaceAll('Cloud TPU Version', 'TPU Version')
  assert.match(newHtml, /TPU Version<br>\(per chip-hour\)/)
  assert.doesNotMatch(newHtml, /Cloud TPU Version/)
  const newResult = tpu.parse(newHtml, { now: NOW })
  assert.deepEqual(newResult, result)

  // Reject wrong unit label even when the short "TPU Version" header is used
  const wrongUnit = newHtml.replace('(per chip-hour)', '(per core-hour)')
  assert.throws(() => tpu.parse(wrongUnit, { now: NOW }), /target table/)
  assert.throws(() => tpu.parse(newHtml + oldHtml, { now: NOW }), /expected 1, got 2/)
  assert.throws(
    () => tpu.parse(oldHtml.replace('Cloud TPU Version', 'Google TPU Version'), { now: NOW }),
    /target table/,
  )
  // Reject wrong on-demand unit / non-price text
  const badPrice = oldHtml.replace('>$12.00</td>', '>$12.00 / chip</td>')
  assert.throws(() => tpu.parse(badPrice, { now: NOW }), /Unexpected GCP TPU price or unit/)
})
