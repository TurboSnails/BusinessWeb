/* Read the public dividend history table on the fund manager's page. */
const { chromium } = require('playwright')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage()
    await page.goto('https://www.trahk.com.hk/en-hk/trahk-fund/fund-information/', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.querySelector('#dividendsTable')?.innerText.includes('2017'))
    const rows = await page.locator('#dividendsTable tbody tr').allInnerTexts()
    const items = rows.map(row => row.split('\t').map(s => s.trim()).filter(Boolean))
    console.log(items.length,items[0],items.at(-1))
    writeFileSync(join('/tmp/L258','dividends.json'), JSON.stringify(items))
  } finally {
    await browser.close()
  }
})()
