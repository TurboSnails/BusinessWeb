import { it, expect } from "vitest";
import { parseSecurityQuery } from "./valuationApi";

it.each([
  ["hk:00700", "hk", "00700"],
  ["700.HK", "hk", "00700"],
  ["HK：700", "hk", "00700"],
  ["600519.SH", "cn", "600519"],
  ["cn:000001", "cn", "000001"],
  ["us:BRK.B", "us", "BRK.B"],
  ["招商银行", undefined, "招商银行"],
])("解析证券代码与市场 %s", (query, market, term) => {
  expect(parseSecurityQuery(query)).toEqual({ market, term });
});
