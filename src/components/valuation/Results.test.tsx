import { useState } from "react";
import { MemoryRouter } from 'react-router-dom';
import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect } from "vitest";
import Results from "./Results";
import fixture from "../../features/valuation/report.fixture.json";
import { importReport, calculateReport } from "../../features/valuation";
it("recalculates scenario prices from user assumptions and retains financial facts", () => {
  const original = importReport(JSON.stringify(fixture));
  let latest = original;
  function Workbench() {
    const [report, setReport] = useState(original);
    return (
      <Results
        report={report}
        onChange={(r) => {
          latest = r;
          setReport(r);
        }}
      />
    );
  }
  render(<MemoryRouter><Workbench /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText("预测 EPS"), {
    target: { value: "10" },
  });
  fireEvent.change(screen.getByLabelText("目标 P/E"), {
    target: { value: "20" },
  });
  expect(latest.results.base.pe.price).toBe(200);
  expect(latest.snapshot).toEqual(original.snapshot);
  fireEvent.click(screen.getByLabelText("P/E 市盈率适用"));
  expect(latest.results.base.pe.status).toBe("notApplicable");
});

it("labels financial PB-ROE and refuses DCF even when old assumptions enabled it", () => {
  const original = importReport(JSON.stringify(fixture));
  const snapshot = { ...original.snapshot, financial: true };
  const report = calculateReport(snapshot, original.assumptions, original);
  render(<MemoryRouter><Results report={report} onChange={() => {}} /></MemoryRouter>);
  expect(screen.getByText("PB-ROE（金融企业）")).toBeTruthy();
  expect(screen.getByText(/金融企业估值：不适用 DCF/)).toBeTruthy();
  for (const label of ["DCF 现金流折现适用", "多阶段 DCF适用"]) {
    const checkbox = screen.getByLabelText(label) as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.checked).toBe(false);
  }
  expect(report.results.base.dcf).toMatchObject({ status: "notApplicable", price: null });
  expect(report.results.base.multistage).toMatchObject({ status: "notApplicable", price: null });
});
