import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dcf, { dcfPriceRelation } from "./Dcf";
import { loadDcfRecords } from "../features/dcf";
import { buildAutoDcf } from "../features/dcf/autoDcf";

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function fillRequired(overrides: Record<string, string> = {}) {
  const data: Record<string, string> = {
    公司名称: "贵州茅台",
    股票代码: "600519",
    起始自由现金流: "100",
    流通股数: "10",
    当前股价: "100",
    有息负债: "0",
    ...overrides,
  };
  for (const [label, value] of Object.entries(data)) fill(label, value);
}

describe("现金流折现估值页", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("填入必要项后给出合理价与中性的现价关系，不显示 BUY/SELL", () => {
    render(<Dcf />);
    expect(screen.getByText(/请填写起始自由现金流/)).toBeTruthy();
    fillRequired();
    // 100 亿起始 FCF / 10 亿股 → 合理价 144.62，高于现价 100
    expect(screen.getAllByText("¥144.62").length).toBeGreaterThan(0);
    expect(screen.getByText("现价低于模型合理价")).toBeTruthy();
    expect(screen.queryByText(/^(BUY|SELL)$/)).toBeNull();
  });

  it('标题下面用大白话说这页做什么、数能不能信；口径原文收起不删', () => {
    render(<Dcf />);
    expect(screen.getByText(/估一个合理价。算出来的数是粗算，只当参考/)).toBeTruthy();
    const raw = screen.getByText(/五年现金流折现 \+ 终值 \+ 股权桥接/);
    expect((raw.closest("details") as HTMLDetailsElement).open).toBe(false);
  });

  it.each([
    [0.1, "现价低于模型合理价"],
    [-0.1, "现价高于模型合理价"],
    [0, "现价等于模型合理价"],
    [null, "暂不可比"],
  ])("MOS %s 的明细描述为 %s", (mos, text) => {
    expect(dcfPriceRelation(mos)).toBe(text);
  });

  it("旧 SELL 记录仍可载入，但明细只显示价格关系且不改存储 verdict", () => {
    render(<Dcf />);
    fillRequired({ 当前股价: "300" });
    fireEvent.click(screen.getByRole("button", { name: /保存本次分析/ }));
    expect(loadDcfRecords()[0].result.verdict).toBe("SELL");
    fill("公司名称", "另一家公司");
    fireEvent.click(screen.getByRole("button", { name: "载入" }));
    expect(screen.getByText("现价高于模型合理价")).toBeTruthy();
    expect(screen.queryByText(/^(BUY|SELL)$/)).toBeNull();
    expect(loadDcfRecords()[0].result.verdict).toBe("SELL");
  });

  it("有结果时显示 5×5 敏感性矩阵，数据不全时不显示", () => {
    render(<Dcf />);
    expect(screen.queryByRole("table", { name: "DCF 敏感性矩阵" })).toBeNull();
    fillRequired();
    const table = screen.getByRole("table", { name: "DCF 敏感性矩阵" });
    // 表头 1 行 + 5 行折现率；每行 1 个行标题 + 5 个格子
    expect(table.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(table.querySelectorAll("tbody tr:first-child td")).toHaveLength(6);
    expect(table.querySelector(".dcf-sens__center")?.textContent).toBe("¥144.62");
  });

  it("合理价超过现价 3 倍时不显示可用价格、敏感性矩阵或候选买入动作", () => {
    render(<Dcf />);
    fillRequired({ 当前股价: "15" });
    expect(screen.getAllByText(/合理价异常，需人工核对/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("table", { name: "DCF 敏感性矩阵" })).toBeNull();
    expect(screen.queryByRole("button", { name: "加入候选池（记下买入参考价）" })).toBeNull();
    expect(screen.queryByText("¥144.62")).toBeNull();
    expect(screen.getByText(/异常结果不参与候选提醒或研究筛选/)).toBeTruthy();
  });

  it("从公司研究页带参数打开时预填名称、市场、币种和当前价", () => {
    window.history.pushState({}, "", "/dcf?company=%E8%85%BE%E8%AE%AF%E6%8E%A7%E8%82%A1&code=0700&market=hk&currency=HKD&price=512.5&priceDate=2026-11-03");
    try {
      render(<Dcf />);
      expect((screen.getByLabelText("公司名称") as HTMLInputElement).value).toBe("腾讯控股");
      expect((screen.getByLabelText("股票代码") as HTMLInputElement).value).toBe("0700");
      expect((screen.getByLabelText("当前股价") as HTMLInputElement).value).toBe("512.5");
      expect((screen.getByLabelText("市场") as HTMLSelectElement).value).toBe("hk");
      expect((screen.getByLabelText("币种") as HTMLSelectElement).value).toBe("HKD");
      expect(screen.getByText(/研究价格 512.5 HKD（2026-11-03）/)).toBeTruthy();
      fill("当前股价", "600");
      expect(screen.queryByText(/2026-11-03/)).toBeNull();
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("保存后再次分析同一家公司会覆盖上一次的记录", () => {
    render(<Dcf />);
    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: /保存本次分析/ }));
    expect(screen.getByText(/已保存 贵州茅台/)).toBeTruthy();
    expect(loadDcfRecords()).toHaveLength(1);

    fill("当前股价", "300");
    fireEvent.click(screen.getByRole("button", { name: /保存并覆盖 贵州茅台/ }));
    expect(screen.getByText(/已覆盖 贵州茅台/)).toBeTruthy();

    const records = loadDcfRecords();
    expect(records).toHaveLength(1);
    expect(records[0].input.currentPrice).toBe(300);
  });

  it("不同公司各存一条，可从列表载入", () => {
    render(<Dcf />);
    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: /保存本次分析/ }));
    fillRequired({ 公司名称: "腾讯控股", 股票代码: "0700" });
    fireEvent.click(screen.getByRole("button", { name: /保存本次分析/ }));
    expect(loadDcfRecords()).toHaveLength(2);

    // 载入第一条后表单被覆盖，再次保存仍是两家
    fireEvent.click(screen.getAllByRole("button", { name: "载入" })[1]);
    expect(screen.getByText(/已载入/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /保存并覆盖/ }));
    expect(loadDcfRecords()).toHaveLength(2);
  });

  it("WACC 可回填为折现率", () => {
    render(<Dcf />);
    fillRequired();
    fill("市值", "1000");
    fill("有息负债", "200");
    fill("β 值", "1.2");
    fill("利息支出", "10");
    fill("税前收入", "300");
    fill("所得税", "75");
    fill("无风险利率 (%)", "3");
    fill("市场预期回报 (%)", "8");
    expect(screen.getByText(/WACC 8\.13%/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "用 WACC 作为折现率" }));
    expect((screen.getByLabelText("期望折现率 (%)") as HTMLInputElement).value).toBe(
      "8.13",
    );
  });
  it("搜索股票后自动填好假设并给出合理价，改动后可恢复自动值", async () => {
    const YI = 1e8;
    const library = { schemaVersion: 1, generatedAt: "2026-10-20T00:00:00Z", universe: 1, issues: [],
      riskFree: { cn: { value: 1.65, date: "2026-10-19", label: "中国10年期国债" }, us: { value: 4.2, date: "2026-10-16", label: "美国10年期国债" } },
      items: [{ m: "cn", c: "600519", n: "贵州茅台", g: ["沪深300"], px: 1324.97, pxDate: "2026-10-19", ccy: "CNY", fy: "2025-12-31",
        years: [["2025", 1688 * YI, 615 * YI, 31 * YI], ["2024", 1709 * YI, 925 * YI, 47 * YI], ["2023", 1477 * YI, 666 * YI, 26 * YI], ["2022", 1241 * YI, 367 * YI, 53 * YI]],
        cash: 516.9 * YI, inv: 88.7 * YI, debt: 2.3 * YI, shares: 12.5 * YI, interest: 0.3 * YI, pretax: 1147.6 * YI, tax: 294.4 * YI, ebitda: 1170.7 * YI, ni: 823.2 * YI,
        beta: 0.9, betaRaw: 0.85, betaWeeks: 104, src: "https://example.com", at: "2026-10-20",
        ind: "食品饮料", fyh: { now: 3.5, pct: 64, med: 3.3, lo: 1.3, hi: 5.1, n: 55 } }] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(library), { status: 200 })));
    render(<Dcf />);
    const search = await screen.findByLabelText("搜索股票名称或代码");
    await screen.findByText(/共 1 家/);
    fireEvent.change(search, { target: { value: "茅台" } });
    fireEvent.click(screen.getByRole("button", { name: /贵州茅台/ }));
    expect((screen.getByLabelText("公司名称") as HTMLInputElement).value).toBe("贵州茅台");
    expect((screen.getByLabelText("有息负债") as HTMLInputElement).value).toBe("2.3");
    expect(screen.getByText(/近3年平均（2023–2025年报/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "估值结论 · 贵州茅台" })).toBeTruthy();
    expect(screen.getByText(/本次估算采用预填库收盘价.*2026-10-19/)).toBeTruthy();
    expect(screen.getByText("买入参考价", { selector: "small" })).toBeTruthy();
    expect(screen.getByText(/^可信度/, { selector: ".dcf-cred" })).toBeTruthy();
    // 一键估算后完整参数默认收起，关键假设用滑块调整
    expect((screen.getByText(/完整参数（进阶）/).closest("details") as HTMLDetailsElement).open).toBe(false);
    fireEvent.change(screen.getByRole("slider", { name: "折现率" }), { target: { value: "12" } });
    expect((screen.getByLabelText("期望折现率 (%)") as HTMLInputElement).value).toBe("12");
    fill("五年成长率 (%)", "3");
    expect(screen.getByText(/已手动修改（自动值 11）/)).toBeTruthy();
    expect(screen.getByText(/高于近 5 年/)).toBeTruthy();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    fireEvent.click(screen.getByRole("button", { name: "加入候选池（记下买入参考价）" }));
    expect((await screen.findByRole("alert")).textContent).toContain("未保存到本机");
    expect(screen.queryByText(/已加入候选池/)).toBeNull();
    expect(localStorage.getItem("rn-candidates")).toBeNull();
    setItem.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "重试本机保存" }));
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem("rn-candidates") ?? "[]")).toHaveLength(1));
    const pool = JSON.parse(localStorage.getItem("rn-candidates") ?? "[]");
    expect(pool[0]).toMatchObject({ market: "cn", code: "600519" });
    expect(pool[0].note).toMatch(/^DCF .*买入参考 ¥/);
    expect(screen.getByRole("button", { name: "移出候选池" })).toBeTruthy();
    const growthField = screen.getByLabelText("五年成长率 (%)").closest(".dcf-field") as HTMLElement;
    fireEvent.click(within(growthField).getByRole("button", { name: "恢复" }));
    expect((screen.getByLabelText("五年成长率 (%)") as HTMLInputElement).value).toBe("11");
  });

  it("自动预填且合理价偏高时不当买点；改过假设则保留原结论并提醒核对；估值数值不变", async () => {
    const YI = 1e8;
    const riskFree = { cn: { value: 1.8, date: "2026-11-13", label: "中国10年期国债" }, us: { value: 4, date: "2026-11-13", label: "美国10年期国债" } };
    const base = { m: "cn" as const, c: "000001", n: "稳价", g: ["沪深300"], px: 25, pxDate: "2026-11-13", ccy: "CNY" as const, fy: "2025-12-31", ind: "食品饮料",
      years: [["2025", 100 * YI, 30 * YI, 2 * YI], ["2024", 95 * YI, 29 * YI, 2 * YI], ["2023", 90 * YI, 28 * YI, 2 * YI]],
      cash: 50 * YI, inv: 0, debt: 0, shares: 10 * YI, interest: 0, pretax: 40 * YI, tax: 8 * YI, ebitda: 40 * YI, ni: 30 * YI, beta: 0.8, betaRaw: 0.8, betaWeeks: 104, src: "https://example.com", at: "2026-11-14" };
    const library = { schemaVersion: 1, generatedAt: "2026-11-14T00:00:00Z", universe: 1, issues: [], riskFree, items: [base] };
    // 写进 dcf-auto.json 的数值仍是原样：买入参考价照算，页面层的处理不回写
    const summary = [...buildAutoDcf(library as never).values()][0];
    expect(summary.fair! / 25).toBeGreaterThan(2);
    expect(summary.buyBelow).toBeCloseTo(summary.fair! * 0.8);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(library), { status: 200 })));
    render(<Dcf />);
    fireEvent.change(await screen.findByLabelText("搜索股票名称或代码"), { target: { value: "稳价" } });
    await screen.findByText(/共 1 家/);
    fireEvent.click(screen.getByRole("button", { name: /稳价/ }));
    const lead = () => document.querySelector(".dcf-verdict-card__lead")!.textContent;
    expect(lead()).toBe("这个估值多半算偏了，别当买点。");
    expect(document.querySelector(".dcf-verdict-card")!.className).toContain("is-caution");
    expect(screen.getByText("不参与判断", { selector: "small" })).toBeTruthy();
    expect(screen.queryByText(/先核对假设/)).toBeNull();
    fill("期望折现率 (%)", String(Number((screen.getByLabelText("期望折现率 (%)") as HTMLInputElement).value) + 0.1));
    expect(lead()).toContain("值得深入研究");
    expect(screen.getByText("比现价高出一倍以上，先核对假设。")).toBeTruthy();
  });

  it("金融股页面展示 PB-ROE 与估值口径，不生成 DCF 结论", async () => {
    const YI = 1e8;
    const library = { schemaVersion: 1, generatedAt: "2026-11-30T00:00:00Z", universe: 1, issues: [],
      riskFree: { cn: { value: 1.65, date: "2026-11-30", label: "中国10年期国债" }, us: { value: 4.2, date: "2026-11-30", label: "美国10年期国债" } },
      items: [{ m: "cn", c: "000001", n: "平安银行", g: ["沪深300"], px: 12.22, pxDate: "2026-11-30", ccy: "CNY", fy: "2025-12-31", fin: true, org: "银行",
        years: [["2025", 1300 * YI, null, null, null, null, null, 42 * YI, 450 * YI], ["2024", 1400 * YI, null, null, null, null, null, 44 * YI, 420 * YI], ["2023", 1500 * YI, null, null, null, null, null, 40 * YI, 390 * YI]],
        cash: null, inv: null, debt: null, shares: 194 * YI, interest: null, pretax: null, tax: null, ebitda: null, ni: 42 * YI, eq: 450 * YI, dps: 0.596,
        beta: 1, betaRaw: 1, betaWeeks: 104, src: "https://example.com", at: "2026-11-30" }] };
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => library })));
    render(<Dcf />);
    const search = await screen.findByLabelText("搜索股票名称或代码");
    fireEvent.change(search, { target: { value: "000001" } });
    fireEvent.click(await screen.findByRole("button", { name: /平安银行/ }));
    expect(await screen.findByRole("heading", { name: "金融企业估值（PB-ROE）· 平安银行" })).toBeTruthy();
    expect(screen.getByText("PB-ROE 合理价", { selector: "small" })).toBeTruthy();
    expect(screen.getByText("股息贴现（对照）", { selector: "small" })).toBeTruthy();
    expect(screen.getByText("估值口径", { selector: "strong" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "估值结论 · 平安银行" })).toBeNull();
  });

  it("最上面的结论卡：没选公司时没有；填好后先说粗算值和现价；读库失败不冒出结论", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("离线"); }));
    render(<Dcf />);
    await screen.findByPlaceholderText(/预填库暂不可用/);
    expect(screen.queryByTestId("dcf-summary")).toBeNull();
    fillRequired();
    expect(screen.getByTestId("dcf-summary").textContent).toContain("电脑粗算每股值 ¥144.62，现在 ¥100.00，便宜 31%");
  });
});
