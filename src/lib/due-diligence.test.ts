import { describe, expect, it } from "vitest";
import {
  hasSupplierScoring,
  isDueDiligenceComplete,
  missingDueDiligenceChecks,
  REQUIRED_DUE_DILIGENCE_CHECK_IDS,
  requiresDueDiligence,
} from "@/lib/due-diligence";
import type { Evaluation } from "@/lib/types";

const checks = (results: string[]): Evaluation["section12"]["checks"] =>
  REQUIRED_DUE_DILIGENCE_CHECK_IDS.map((id, index) => ({
    id,
    result: results[index] ?? "",
    date: "",
    notes: "",
  }));

const section12 = (
  overrides: Partial<Evaluation["section12"]> = {}
): Evaluation["section12"] => ({
  requestingCompany: "",
  requestingArea: "",
  purchaseCategory: "",
  estimatedAnnualAmount: "",
  risk: "PENDIENTE",
  reviewType: "INICIAL",
  riskCategories: {},
  redFlag: false,
  redFlagNotes: "",
  computedRisk: "PENDIENTE",
  checks: checks(["", "", ""]),
  ...overrides,
});

describe("due-diligence gate", () => {
  it("lists every check without a result and treats N/A as complete", () => {
    const results = REQUIRED_DUE_DILIGENCE_CHECK_IDS.map(() => "CONFORME");
    results[1] = "";
    results[2] = "N/A";
    const incomplete = checks(results);
    expect(missingDueDiligenceChecks(incomplete)).toEqual([
      REQUIRED_DUE_DILIGENCE_CHECK_IDS[1],
    ]);
    expect(isDueDiligenceComplete(incomplete)).toBe(false);

    results[1] = "N/A";
    const complete = checks(results);
    expect(missingDueDiligenceChecks(complete)).toEqual([]);
    expect(isDueDiligenceComplete(complete)).toBe(true);
  });

  it("requires every canonical check even if the checklist is absent or empty", () => {
    expect(missingDueDiligenceChecks([])).toEqual([
      ...REQUIRED_DUE_DILIGENCE_CHECK_IDS,
    ]);
    expect(isDueDiligenceComplete([])).toBe(false);
    expect(isDueDiligenceComplete(undefined)).toBe(false);
    expect(
      missingDueDiligenceChecks([
        { id: "unknown-check", result: "CONFORME", date: "", notes: "" },
      ])
    ).toEqual([...REQUIRED_DUE_DILIGENCE_CHECK_IDS]);
  });

  it("detects supplier scoring from ratings or a red flag", () => {
    expect(hasSupplierScoring(section12())).toBe(false);
    expect(
      hasSupplierScoring(section12({ riskCategories: { financial: 1 } }))
    ).toBe(true);
    expect(
      hasSupplierScoring(section12({ riskCategories: { financial: 0 } }))
    ).toBe(false);
    expect(hasSupplierScoring(section12({ redFlag: true }))).toBe(true);
  });

  it("requires due diligence before scoring or a positive decision", () => {
    expect(
      requiresDueDiligence(section12(), { approvalDecision: false })
    ).toBe(false);
    expect(
      requiresDueDiligence(section12(), { approvalDecision: true })
    ).toBe(true);
    expect(
      requiresDueDiligence(
        section12({ riskCategories: { operational: 2 } }),
        { approvalDecision: false }
      )
    ).toBe(true);
  });
});
