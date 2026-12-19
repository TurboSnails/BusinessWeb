import { afterEach, describe, expect, it, vi } from 'vitest';
import { etfIndexLink, indexPositionUrl } from './etf-index-link';

describe('ETF 关联指数的位置全景链接', () => {
  it('直接跟踪：中证1000ETF 对应中证1000', () => {
    expect(etfIndexLink('159845')).toEqual({ index: '000852.SH', name: '中证1000', relation: 'tracks' });
  });

  it('相近指数：科创芯片ETF 跟踪的指数未收录，给中华半导体芯片并写明实际跟踪的指数', () => {
    const link = etfIndexLink('588200');
    expect(link?.relation).toBe('related');
    expect(link?.index).toBe('990001.CSI');
    expect(link?.tracked).toMatch(/^000685 /);
  });

  it('黄金ETF 不跟踪股票指数，没有链接', () => {
    expect(etfIndexLink('518880')).toBeUndefined();
  });

  it('链接到站点根目录的指数全景，并直接打开位置全景', () => {
    expect(indexPositionUrl('000852.SH')).toBe('/index-panorama/#/index/000852.SH?metric=position');
  });

  // 【本站新增】GitHub Pages 上 Train 的 base 是 /BusinessWeb/train/，指数全景在 /BusinessWeb/index-panorama/
  afterEach(() => { vi.unstubAllEnvs(); });
  it('跟随主站 base：Pages 子路径下指向 /BusinessWeb/index-panorama/', () => {
    vi.stubEnv('BASE_URL', '/BusinessWeb/train/');
    expect(indexPositionUrl('000852.SH')).toBe('/BusinessWeb/index-panorama/#/index/000852.SH?metric=position');
    vi.stubEnv('BASE_URL', '/train');
    expect(indexPositionUrl('000852.SH')).toBe('/index-panorama/#/index/000852.SH?metric=position');
  });
});
