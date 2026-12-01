// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteDcfRecord,
  findDcfRecord,
  isDcfRecord,
  loadDcfRecords,
  makeDcfKey,
  makeDcfRecord,
  migrateDcfRecords,
  saveDcfRecord,
} from "./storage.ts";
import type { DcfRecord } from "./types.ts";
import { calculateSheetDcf } from "./engine.ts";
import { calculateWacc } from "./wacc.ts";
import { calculateMultiples } from "./multiples.ts";
import { sampleInput } from "./fixtures.ts";

function record(overrides: Record<string, unknown> = {}, savedAt = "2026-10-07T00:00:00.000Z") {
  const input = sampleInput(overrides);
  return makeDcfRecord(
    input,
    {
      result: calculateSheetDcf(input),
      wacc: calculateWacc(input),
      multiples: calculateMultiples(input),
    },
    savedAt,
  );
}

describe("makeDcfKey", () => {
  it("代码能对上证券主键时按主键唯一标识一家公司，名称不参与", () => {
    expect(makeDcfKey(sampleInput())).toBe("dcf|CN.SH.600519");
    expect(makeDcfKey(sampleInput({ code: " 600519 ", company: "样例 公司" }))).toBe(
      makeDcfKey(sampleInput()),
    );
    expect(makeDcfKey(sampleInput({ company: "贵州茅台" }))).toBe(makeDcfKey(sampleInput()));
    expect(makeDcfKey(sampleInput({ market: "hk" }))).not.toBe(
      makeDcfKey(sampleInput()),
    );
    expect(makeDcfKey(sampleInput({ market: "hk", code: "700" }))).toBe("dcf|HK.00700");
    expect(makeDcfKey(sampleInput({ market: "hk", code: "0700.HK" }))).toBe("dcf|HK.00700");
    expect(makeDcfKey(sampleInput({ market: "us", code: "brk.b" }))).toBe("dcf|US.BRK-B");
  });

  it("对不上主键（其他市场、代码不规范）时沿用 市场+代码+名称", () => {
    expect(makeDcfKey(sampleInput({ market: "other", code: "7203" }))).toBe("dcf|other|7203|样例公司");
    expect(makeDcfKey(sampleInput({ code: "C1", company: "公司1" }))).toBe("dcf|cn|C1|公司1");
    expect(makeDcfKey(sampleInput({ code: "", company: "无代码" }))).toBe("dcf|cn||无代码");
  });

  it("代码与名称都为空时落在「未命名」", () => {
    expect(makeDcfKey(sampleInput({ code: "", company: "  " }))).toBe("未命名");
  });
});

describe("dcf 记录持久化", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("同一家公司再次保存时覆盖上一次的记录", () => {
    saveDcfRecord(record({ currentPrice: 15 }, "2026-10-01T00:00:00.000Z"));
    saveDcfRecord(record({ currentPrice: 30 }, "2026-10-07T00:00:00.000Z"));
    const all = loadDcfRecords();
    expect(all).toHaveLength(1);
    expect(all[0].savedAt).toBe("2026-10-07T00:00:00.000Z");
    expect(all[0].result.mos).toBeCloseTo((129.621189 - 30) / 30, 5);
  });

  it("同一证券使用不同名称再次保存时也只留最新一条", () => {
    saveDcfRecord(record({ market: "us", code: "NVDA", company: "英伟达" }, "2026-10-01T00:00:00.000Z"));
    saveDcfRecord(record({ market: "us", code: "NVDA", company: "NVIDIA" }, "2026-10-07T00:00:00.000Z"));
    const all = loadDcfRecords();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ key: "dcf|US.NVDA", company: "NVIDIA", savedAt: "2026-10-07T00:00:00.000Z" });
  });

  it("不同公司各存一条，新的置顶", () => {
    saveDcfRecord(record({ code: "600519" }));
    saveDcfRecord(record({ code: "000001", company: "平安银行" }));
    const all = loadDcfRecords();
    expect(all).toHaveLength(2);
    expect(all[0].code).toBe("000001");
  });

  it("最多保留 20 条", () => {
    for (let i = 0; i < 25; i++)
      saveDcfRecord(record({ code: "C" + i, company: "公司" + i }));
    expect(loadDcfRecords()).toHaveLength(20);
  });

  it("写入失败时返回失败而不抛错", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const r = saveDcfRecord(record());
    expect(r.ok).toBe(false);
    expect(r.error).toContain("未保存");
  });

  it("读取时丢弃脏数据", () => {
    localStorage.setItem(
      "businessweb.dcf.v1",
      JSON.stringify([{ nope: true }, record(), null, 42]),
    );
    expect(loadDcfRecords()).toHaveLength(1);
  });

  it("按 key 查找与删除", () => {
    const r = record();
    saveDcfRecord(r);
    expect(findDcfRecord(r.key)?.key).toBe(r.key);
    expect(deleteDcfRecord(r.key).ok).toBe(true);
    expect(loadDcfRecords()).toHaveLength(0);
    expect(findDcfRecord(r.key)).toBeNull();
  });

  it("isDcfRecord 拒绝结构不完整的记录", () => {
    expect(isDcfRecord(record())).toBe(true);
    expect(isDcfRecord({ ...record(), schemaVersion: 2 })).toBe(false);
    expect(isDcfRecord({ ...record(), input: null })).toBe(false);
    expect(
      isDcfRecord({ ...record(), result: { status: "calculated" } }),
    ).toBe(false);
  });
});

describe("dcf 旧键迁移（6.2）", () => {
  const KEY = "businessweb.dcf.v1";
  const legacy = (overrides: Record<string, unknown>, savedAt: string, key: string): DcfRecord => ({ ...record(overrides, savedAt), key });
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("旧四段式键改成主键；同一证券只留最新一条，不同证券与对不上主键的都保留", () => {
    const old = [
      legacy({ market: "hk", code: "700", company: "腾讯" }, "2026-10-01T00:00:00.000Z", "dcf|hk|700|腾讯"),
      legacy({ market: "us", code: "NVDA", company: "英伟达" }, "2026-10-03T00:00:00.000Z", "dcf|us|NVDA|英伟达"),
      legacy({ market: "hk", code: "00700", company: "腾讯控股" }, "2026-10-05T00:00:00.000Z", "dcf|hk|00700|腾讯控股"),
      legacy({ market: "other", code: "7203", company: "丰田" }, "2026-09-01T00:00:00.000Z", "dcf|other|7203|丰田"),
    ];
    const out = migrateDcfRecords(old);
    expect(out.map((r) => r.key)).toEqual(["dcf|US.NVDA", "dcf|HK.00700", "dcf|other|7203|丰田"]);
    expect(out[1].company).toBe("腾讯控股");
    expect(out[1].savedAt).toBe("2026-10-05T00:00:00.000Z");
    // 幂等：再迁一次原样返回
    expect(migrateDcfRecords(out)).toBe(out);
  });

  it("读出时迁移并写回；旧键仍能查到、删掉", () => {
    localStorage.setItem(KEY, JSON.stringify([
      legacy({ market: "us", code: "BRK.B", company: "伯克希尔" }, "2026-10-02T00:00:00.000Z", "dcf|us|BRK.B|伯克希尔"),
      legacy({ market: "us", code: "BRK-B", company: "Berkshire" }, "2026-10-01T00:00:00.000Z", "dcf|us|BRK-B|berkshire"),
    ]));
    const all = loadDcfRecords();
    expect(all.map((r) => [r.key, r.company])).toEqual([["dcf|US.BRK-B", "伯克希尔"]]);
    expect(JSON.parse(localStorage.getItem(KEY) ?? "[]").map((r: DcfRecord) => r.key)).toEqual(["dcf|US.BRK-B"]);
    expect(findDcfRecord("dcf|us|BRK.B|伯克希尔")?.company).toBe("伯克希尔");
    expect(findDcfRecord("dcf|US.BRK-B")?.company).toBe("伯克希尔");
    expect(deleteDcfRecord("dcf|us|BRK-B|berkshire").ok).toBe(true);
    expect(loadDcfRecords()).toEqual([]);
  });

  it("旧标签页按旧键再存一条同一证券的记录：下次读出时合并，保留较新的", () => {
    saveDcfRecord(record({ market: "hk", code: "00700", company: "腾讯控股" }, "2026-10-01T00:00:00.000Z"));
    const stale = legacy({ market: "hk", code: "700", company: "腾讯" }, "2026-10-09T00:00:00.000Z", "dcf|hk|700|腾讯");
    localStorage.setItem(KEY, JSON.stringify([stale, ...JSON.parse(localStorage.getItem(KEY) ?? "[]")]));
    const all = loadDcfRecords();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ key: "dcf|HK.00700", company: "腾讯", savedAt: "2026-10-09T00:00:00.000Z" });
  });
});
