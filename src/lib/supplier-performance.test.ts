import { describe, expect, it } from "vitest";
import {
  addThreeMonths,
  calculateQuarterlyScore,
  canRecordQuarterlyReview,
  classifyQuarterlyScore,
  currentQuarterIncidentCounts,
  todayInSantoDomingo,
  QUARTERLY_CRITERIA,
  validateFirstServiceReview,
  validateIncidentReport,
  validateQuarterlyReview,
} from "./supplier-performance";

describe("supplier performance calculations", () => {
  it("calculates weighted quarterly scores and applies the requested bands", () => {
    const perfect = Object.fromEntries(
      QUARTERLY_CRITERIA.map(({ id }) => [id, 5])
    );
    expect(calculateQuarterlyScore(perfect)).toBe(100);
    expect(classifyQuarterlyScore(90)).toBe("A");
    expect(classifyQuarterlyScore(89.99)).toBe("B");
    expect(classifyQuarterlyScore(79.99)).toBe("C");
    expect(classifyQuarterlyScore(69.99)).toBe("D");
    expect(classifyQuarterlyScore(59.99)).toBe("E");
  });

  it("advances a quarter while clamping dates at month end", () => {
    expect(addThreeMonths("2026-01-31")).toBe("2026-04-30");
    expect(addThreeMonths("2026-11-25")).toBe("2027-02-25");
    expect(addThreeMonths("invalid")).toBeNull();
  });

  it("uses the organization's local date around midnight", () => {
    expect(todayInSantoDomingo(new Date("2026-11-25T02:00:00Z"))).toBe("2026-11-24");
  });

  it("counts incident severity only within the current quarter", () => {
    expect(
      currentQuarterIncidentCounts(
        [
          { incident_date: "2026-10-01", severity: "ALTA", impact_level: "HIGH" },
          { incident_date: "2026-11-02", severity: "MEDIA", impact_level: "MEDIUM" },
          { incident_date: "2026-09-30", severity: "CRITICA", impact_level: "CRITICAL" },
        ],
        new Date("2026-11-25T12:00:00Z")
      )
    ).toEqual({ critical: 0, high: 1, medium: 1 });
  });

  it("keeps quarterly reviews available after the first service", () => {
    expect(canRecordQuarterlyReview(true, false)).toBe(true);
    expect(canRecordQuarterlyReview(false, true)).toBe(true);
    expect(canRecordQuarterlyReview(false, false)).toBe(false);
  });
});

describe("supplier performance form validation", () => {
  it("requires explanations for conditional first-service answers", () => {
    const result = validateFirstServiceReview({
      area: "Compras",
      productService: "Servicio",
      purchaseOrderNo: "OC-100",
      serviceDate: "2026-01-10",
      amount: 100,
      evaluator: "Ana",
      overallRating: 4,
      fulfillment: "OBSERVATIONS",
      recommendAgain: "IMPROVEMENTS",
      strengths: "Entrega",
      improvementAspects: "Plazo",
      incidents: "Ninguna",
      finalRecommendation: "RECURRENT",
      evaluatedBy: "Ana",
      reviewedBy: "Luis",
      evaluationDate: "2026-01-12",
    });
    expect(result.errors.fulfillmentObservations).toBe("required");
    expect(result.errors.improvementsRequired).toBe("required");
  });

  it("validates and calculates a quarterly review", () => {
    const criteria = Object.fromEntries(
      QUARTERLY_CRITERIA.map(({ id }) => [id, { score: 5, comments: "" }])
    );
    const result = validateQuarterlyReview({
      category: "Servicios",
      productsServices: "Mantenimiento",
      periodStart: "2026-01-01",
      periodEnd: "2026-03-31",
      orderCount: 2,
      totalAmount: 500,
      areas: "Operaciones, Compras",
      criteria,
      metrics: {
        onTimePercentage: 100,
        ordersWithErrorsPercentage: 0,
        complaints: 0,
        returns: 0,
        incidents: 0,
        criticalIncidents: 0,
        incidentResponseHours: 0,
        unagreedPriceVariations: 0,
      },
      strengths: "Calidad",
      deficiencies: "Ninguna",
      correctiveActions: "Ninguna",
      decision: "MAINTAIN_APPROVED",
      evaluatedBy: "Ana",
      reviewedBy: "Luis",
      evaluationDate: "2026-04-02",
    });
    expect(result.ok).toBe(true);
    expect(result.normalized?.weightedScore).toBe(100);
    expect(result.normalized?.classification).toBe("A");
  });

  it("requires an incident close date when the decision is to close", () => {
    const result = validateIncidentReport({
      area: "Operaciones",
      incidentDate: "2026-04-01",
      reportDate: "2026-04-02",
      reportedBy: "Ana",
      relatedOrder: "OC-12",
      productService: "Mantenimiento",
      kind: "DELIVERY_DELAY",
      description: "Entrega tardía",
      agreedCondition: "Entrega en 3 días",
      identifiedBreach: "Llegó 5 días después",
      evidenceTypes: [],
      impactLevel: "MEDIUM",
      consequences: [],
      supplierNotified: false,
      solutionStatus: "PENDING",
      internalDecision: "CLOSE",
      followUpResponsible: "Ana",
    });
    expect(result.errors.closedDate).toBe("required");
  });
});
