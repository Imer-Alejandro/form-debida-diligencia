export const FIRST_SERVICE_RECOMMENDATIONS = [
  "RECURRENT",
  "OBSERVATION",
  "CORRECTIVE_ACTION",
  "SUSPEND",
  "NOT_RECOMMENDED",
] as const;

export const INCIDENT_TYPES = [
  "DELIVERY_DELAY",
  "WRONG_PRODUCT",
  "WRONG_QUANTITY",
  "DEFECTIVE_PRODUCT",
  "LOW_QUALITY",
  "SPECIFICATION_BREACH",
  "CONTRACT_BREACH",
  "PRICE_DIFFERENCE",
  "INVOICE_ERROR",
  "INCOMPLETE_DOCUMENTS",
  "NO_RESPONSE",
  "POOR_SERVICE",
  "SAFETY_BREACH",
  "WORK_DAMAGE",
  "INCOMPLETE_DELIVERY",
  "RECURRING_PROBLEM",
  "ETHICS_CONCERN",
  "OTHER",
] as const;

export const INCIDENT_IMPACTS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export const INCIDENT_EVIDENCE_TYPES = [
  "PHOTOS",
  "VIDEOS",
  "EMAILS",
  "QUOTATION",
  "PURCHASE_ORDER",
  "INVOICE",
  "RECEIPT",
  "MESSAGES",
  "TECHNICAL_REPORT",
  "OTHER",
] as const;
export const INCIDENT_CONSEQUENCES = [
  "OPERATIONAL_DELAY",
  "REWORK",
  "RETURN",
  "EMERGENCY_PURCHASE",
  "EXTRA_COST",
  "CUSTOMER_IMPACT",
  "PROJECT_IMPACT",
  "PROPERTY_DAMAGE",
  "SAFETY_RISK",
  "FINANCIAL_LOSS",
  "OTHER",
] as const;
export const INCIDENT_DECISIONS = [
  "CLOSE",
  "KEEP_OPEN",
  "WARNING",
  "ACTION_PLAN",
  "PENALTY",
  "SUSPEND",
  "REEVALUATE",
  "LEGAL",
  "DISABLE",
] as const;

export const FIRST_SERVICE_FULFILLMENT = ["YES", "OBSERVATIONS", "NO"] as const;
export const FIRST_SERVICE_REUSE = ["YES", "IMPROVEMENTS", "NO"] as const;

export const QUARTERLY_DECISIONS = [
  "MAINTAIN_APPROVED",
  "MAINTAIN_FOLLOW_UP",
  "ACTION_PLAN",
  "REDUCE_VOLUME",
  "SEARCH_REPLACEMENT",
  "SUSPEND",
  "DISABLE",
] as const;

export const QUARTERLY_CRITERIA = [
  { id: "quality", weight: 20 },
  { id: "delivery", weight: 15 },
  { id: "specifications", weight: 15 },
  { id: "response", weight: 10 },
  { id: "incidentHandling", weight: 10 },
  { id: "price", weight: 10 },
  { id: "commercialTerms", weight: 5 },
  { id: "invoicing", weight: 5 },
  { id: "capacity", weight: 5 },
  { id: "compliance", weight: 5 },
] as const;

export type QuarterlyCriterionId = (typeof QUARTERLY_CRITERIA)[number]["id"];
export type QuarterlyClassification = "A" | "B" | "C" | "D" | "E";

export interface PerformanceValidation {
  ok: boolean;
  errors: Record<string, string>;
  normalized: Record<string, unknown> | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function date(value: unknown): string | null {
  const parsed = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed)) return null;
  const timestamp = Date.parse(`${parsed}T00:00:00.000Z`);
  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === parsed
    ? parsed
    : null;
}

/**
 * Quarterly/follow-up reviews remain available after the first purchase, even
 * when Purchasing has not activated the automatic recurring schedule yet.
 * This lets each service point keep being evaluated without waiting for a due
 * date to be programmed.
 */
export function canRecordQuarterlyReview(
  hasScheduledDueDate: boolean,
  hasFirstServiceReview: boolean
): boolean {
  return hasScheduledDueDate || hasFirstServiceReview;
}

export function todayInSantoDomingo(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function nonNegative(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function rating(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : null;
}

export function calculateQuarterlyScore(
  scores: Partial<Record<QuarterlyCriterionId, number>>
): number {
  const weighted = QUARTERLY_CRITERIA.reduce(
    (sum, criterion) => sum + (scores[criterion.id] ?? 0) * criterion.weight,
    0
  );
  return Math.round((weighted / 5) * 100) / 100;
}

export function classifyQuarterlyScore(score: number): QuarterlyClassification {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "E";
}

export function addThreeMonths(value: string): string | null {
  const start = date(value);
  if (!start) return null;
  const [year, month, day] = start.split("-").map(Number);
  const targetMonth = month - 1 + 3;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(targetYear, normalizedMonth, Math.min(day, lastDay))
  )
    .toISOString()
    .slice(0, 10);
}

export interface IncidentPolicyRecord {
  incident_date: string | null;
  severity?: string | null;
  impact_level?: string | null;
}

export interface IncidentPolicyCounts {
  critical: number;
  high: number;
  medium: number;
}

export function currentQuarterIncidentCounts(
  incidents: IncidentPolicyRecord[],
  today = new Date()
): IncidentPolicyCounts {
  const [year, month] = todayInSantoDomingo(today).split("-").map(Number);
  const quarterStartMonth = Math.floor((month - 1) / 3) * 3;
  const quarterStart = Date.UTC(year, quarterStartMonth, 1);
  return incidents.reduce(
    (counts, incident) => {
      if (!incident.incident_date) return counts;
      const timestamp = Date.parse(`${incident.incident_date}T00:00:00.000Z`);
      if (!Number.isFinite(timestamp) || timestamp < quarterStart) return counts;
      const level =
        incident.impact_level ??
        (incident.severity === "CRITICA" ? "CRITICAL" :
          incident.severity === "ALTA" ? "HIGH" :
            incident.severity === "MEDIA" ? "MEDIUM" : "LOW");
      if (level === "CRITICAL") counts.critical += 1;
      else if (level === "HIGH") counts.high += 1;
      else if (level === "MEDIUM") counts.medium += 1;
      return counts;
    },
    { critical: 0, high: 0, medium: 0 }
  );
}

export function validateFirstServiceReview(input: unknown): PerformanceValidation {
  const data = isRecord(input) ? input : {};
  const errors: Record<string, string> = {};
  const requiredText = [
    "area",
    "productService",
    "purchaseOrderNo",
    "evaluator",
    "strengths",
    "improvementAspects",
    "incidents",
    "evaluatedBy",
    "reviewedBy",
  ];
  for (const key of requiredText) {
    if (!text(data[key])) errors[key] = "required";
  }

  const serviceDate = date(data.serviceDate);
  if (!serviceDate) errors.serviceDate = "invalid_date";
  const evaluationDate = date(data.evaluationDate);
  if (!evaluationDate) errors.evaluationDate = "invalid_date";
  const amount = nonNegative(data.amount);
  if (amount === null) errors.amount = "invalid_amount";
  const overallRating = rating(data.overallRating);
  if (overallRating === null) errors.overallRating = "invalid_rating";
  if (!FIRST_SERVICE_FULFILLMENT.includes(data.fulfillment as never)) {
    errors.fulfillment = "invalid_choice";
  }
  if (
    data.fulfillment === "OBSERVATIONS" &&
    !text(data.fulfillmentObservations)
  ) {
    errors.fulfillmentObservations = "required";
  }
  if (!FIRST_SERVICE_REUSE.includes(data.recommendAgain as never)) {
    errors.recommendAgain = "invalid_choice";
  }
  if (data.recommendAgain === "IMPROVEMENTS" && !text(data.improvementsRequired)) {
    errors.improvementsRequired = "required";
  }
  if (
    !FIRST_SERVICE_RECOMMENDATIONS.includes(data.finalRecommendation as never)
  ) {
    errors.finalRecommendation = "invalid_choice";
  }

  if (Object.keys(errors).length) return { ok: false, errors, normalized: null };
  return {
    ok: true,
    errors,
    normalized: {
      area: text(data.area),
      productService: text(data.productService),
      purchaseOrderNo: text(data.purchaseOrderNo),
      serviceDate,
      amount,
      evaluator: text(data.evaluator),
      overallRating,
      fulfillment: data.fulfillment,
      fulfillmentObservations: text(data.fulfillmentObservations),
      recommendAgain: data.recommendAgain,
      improvementsRequired: text(data.improvementsRequired),
      strengths: text(data.strengths),
      improvementAspects: text(data.improvementAspects),
      incidents: text(data.incidents),
      finalRecommendation: data.finalRecommendation,
      evaluatedBy: text(data.evaluatedBy),
      reviewedBy: text(data.reviewedBy),
      evaluationDate,
    },
  };
}

export function validateIncidentReport(input: unknown): PerformanceValidation {
  const data = isRecord(input) ? input : {};
  const errors: Record<string, string> = {};
  for (const key of [
    "area",
    "reportedBy",
    "relatedOrder",
    "productService",
    "description",
    "agreedCondition",
    "identifiedBreach",
    "followUpResponsible",
  ]) {
    if (!text(data[key])) errors[key] = "required";
  }
  const incidentDate = date(data.incidentDate);
  const reportDate = date(data.reportDate);
  if (!incidentDate) errors.incidentDate = "invalid_date";
  if (!reportDate) errors.reportDate = "invalid_date";
  if (!INCIDENT_TYPES.includes(data.kind as never)) errors.kind = "invalid_choice";
  if (data.kind === "OTHER" && !text(data.kindOther)) errors.kindOther = "required";
  if (!INCIDENT_IMPACTS.includes(data.impactLevel as never)) {
    errors.impactLevel = "invalid_choice";
  }
  if (typeof data.supplierNotified !== "boolean") {
    errors.supplierNotified = "invalid_choice";
  }
  const supplierNotifiedAt = text(data.supplierNotifiedAt)
    ? date(data.supplierNotifiedAt)
    : null;
  if (data.supplierNotified === true && !supplierNotifiedAt) {
    errors.supplierNotifiedAt = "invalid_date";
  }
  const responsibility = text(data.responsibilityStatus);
  if (responsibility && !["YES", "PARTIAL", "NO"].includes(responsibility)) {
    errors.responsibilityStatus = "invalid_choice";
  }
  const solutionStatus = text(data.solutionStatus);
  if (!["YES", "PARTIAL", "NO", "PENDING"].includes(solutionStatus)) {
    errors.solutionStatus = "invalid_choice";
  }
  if (!INCIDENT_DECISIONS.includes(data.internalDecision as never)) {
    errors.internalDecision = "invalid_choice";
  }
  const estimatedImpact = text(data.estimatedImpact)
    ? nonNegative(data.estimatedImpact)
    : null;
  if (text(data.estimatedImpact) && estimatedImpact === null) {
    errors.estimatedImpact = "invalid_amount";
  }
  const estimatedImpactCurrency = text(data.estimatedImpactCurrency);
  if (
    text(data.estimatedImpact) &&
    !["DOP", "USD"].includes(estimatedImpactCurrency)
  ) {
    errors.estimatedImpactCurrency = "invalid_choice";
  }
  const commitmentDate = text(data.commitmentDate) ? date(data.commitmentDate) : null;
  if (text(data.commitmentDate) && !commitmentDate) errors.commitmentDate = "invalid_date";
  const followUpDue = text(data.followUpDue) ? date(data.followUpDue) : null;
  if (text(data.followUpDue) && !followUpDue) errors.followUpDue = "invalid_date";
  if (data.internalDecision !== "CLOSE" && !followUpDue) {
    errors.followUpDue = "required";
  }
  const closedDate = text(data.closedDate) ? date(data.closedDate) : null;
  if (text(data.closedDate) && !closedDate) errors.closedDate = "invalid_date";
  if (
    data.internalDecision === "CLOSE" &&
    !closedDate
  ) {
    errors.closedDate = "required";
  }

  const evidenceTypes = Array.isArray(data.evidenceTypes)
    ? data.evidenceTypes.filter(
        (value): value is string =>
          typeof value === "string" &&
          INCIDENT_EVIDENCE_TYPES.includes(value as never)
      )
    : [];
  const consequences = Array.isArray(data.consequences)
    ? data.consequences.filter(
        (value): value is string =>
          typeof value === "string" &&
          INCIDENT_CONSEQUENCES.includes(value as never)
      )
    : [];
  if (Array.isArray(data.evidenceTypes) && evidenceTypes.length !== data.evidenceTypes.length) {
    errors.evidenceTypes = "invalid_choice";
  }
  if (Array.isArray(data.consequences) && consequences.length !== data.consequences.length) {
    errors.consequences = "invalid_choice";
  }
  if (evidenceTypes.includes("OTHER") && !text(data.evidenceOther)) {
    errors.evidenceOther = "required";
  }
  if (consequences.includes("OTHER") && !text(data.consequenceOther)) {
    errors.consequenceOther = "required";
  }

  if (Object.keys(errors).length) return { ok: false, errors, normalized: null };
  const impactLevel = data.impactLevel as (typeof INCIDENT_IMPACTS)[number];
  const severity =
    impactLevel === "LOW" ? "BAJA" :
      impactLevel === "MEDIUM" ? "MEDIA" :
        impactLevel === "HIGH" ? "ALTA" : "CRITICA";
  const decision = data.internalDecision as (typeof INCIDENT_DECISIONS)[number];
  const status = decision === "CLOSE" ? "CERRADA" :
    decision === "KEEP_OPEN" || decision === "WARNING" ? "ABIERTA" :
      decision === "ACTION_PLAN" ? "CORRECCION_SOLICITADA" : "EN_SEGUIMIENTO";
  const recommendedAction =
    decision === "SUSPEND" ? "SUSPENDER" :
      decision === "DISABLE" ? "DESHOMOLOGAR" :
        decision === "ACTION_PLAN" || decision === "WARNING" || decision === "PENALTY"
          ? "CORREGIR" : "NINGUNO";
  return {
    ok: true,
    errors,
    normalized: {
      area: text(data.area),
      incidentDate,
      reportDate,
      reportedBy: text(data.reportedBy),
      relatedOrder: text(data.relatedOrder),
      productService: text(data.productService),
      kind: data.kind === "OTHER" ? text(data.kindOther) : data.kind,
      description: text(data.description),
      agreedCondition: text(data.agreedCondition),
      identifiedBreach: text(data.identifiedBreach),
      evidenceTypes,
      evidenceOther: text(data.evidenceOther),
      impactLevel,
      consequences,
      consequenceOther: text(data.consequenceOther),
      estimatedImpact,
      estimatedImpactCurrency: estimatedImpact === null
        ? null
        : estimatedImpactCurrency,
      supplierNotified: data.supplierNotified,
      supplierNotifiedAt,
      supplierResponse: text(data.supplierResponse),
      responsibilityStatus: responsibility || null,
      correctiveAction: text(data.correctiveAction),
      commitmentDate,
      solutionStatus,
      internalDecision: decision,
      followUpResponsible: text(data.followUpResponsible),
      followUpDue,
      closedDate,
      closingComments: text(data.closingComments),
      severity,
      status,
      recommendedAction,
    },
  };
}

export function validateQuarterlyReview(input: unknown): PerformanceValidation {
  const data = isRecord(input) ? input : {};
  const errors: Record<string, string> = {};
  const requiredText = [
    "category",
    "productsServices",
    "areas",
    "strengths",
    "deficiencies",
    "correctiveActions",
    "evaluatedBy",
    "reviewedBy",
  ];
  for (const key of requiredText) {
    if (!text(data[key])) errors[key] = "required";
  }

  const periodStart = date(data.periodStart);
  const periodEnd = date(data.periodEnd);
  const evaluationDate = date(data.evaluationDate);
  if (!periodStart) errors.periodStart = "invalid_date";
  if (!periodEnd) errors.periodEnd = "invalid_date";
  if (periodStart && periodEnd && periodEnd < periodStart) {
    errors.periodEnd = "invalid_range";
  }
  if (!evaluationDate) errors.evaluationDate = "invalid_date";
  const orderCount = nonNegative(data.orderCount);
  const totalAmount = nonNegative(data.totalAmount);
  if (orderCount === null || !Number.isInteger(orderCount)) {
    errors.orderCount = "invalid_number";
  }
  if (totalAmount === null) errors.totalAmount = "invalid_amount";

  const criteriaInput = isRecord(data.criteria) ? data.criteria : {};
  const criteria: Record<string, { score: number; comments: string }> = {};
  const scores: Partial<Record<QuarterlyCriterionId, number>> = {};
  for (const criterion of QUARTERLY_CRITERIA) {
    const rawItem = criteriaInput[criterion.id];
    const item = isRecord(rawItem) ? rawItem : {};
    const score = rating(item.score);
    if (score === null) errors[`criteria.${criterion.id}.score`] = "invalid_rating";
    else {
      scores[criterion.id] = score;
      criteria[criterion.id] = { score, comments: text(item.comments) };
    }
  }

  const metricsInput = isRecord(data.metrics) ? data.metrics : {};
  const metrics: Record<string, number> = {};
  for (const key of ["onTimePercentage", "ordersWithErrorsPercentage"]) {
    const value = nonNegative(metricsInput[key]);
    if (value === null || value > 100) errors[`metrics.${key}`] = "invalid_percentage";
    else metrics[key] = value;
  }
  for (const key of [
    "complaints",
    "returns",
    "incidents",
    "criticalIncidents",
    "incidentResponseHours",
    "unagreedPriceVariations",
  ]) {
    const value = nonNegative(metricsInput[key]);
    if (value === null || (key !== "incidentResponseHours" && !Number.isInteger(value))) {
      errors[`metrics.${key}`] = "invalid_number";
    } else metrics[key] = value;
  }
  if (!QUARTERLY_DECISIONS.includes(data.decision as never)) {
    errors.decision = "invalid_choice";
  }
  const improvementDeadline = text(data.improvementDeadline)
    ? date(data.improvementDeadline)
    : null;
  if (text(data.improvementDeadline) && !improvementDeadline) {
    errors.improvementDeadline = "invalid_date";
  }

  if (Object.keys(errors).length) return { ok: false, errors, normalized: null };
  const weightedScore = calculateQuarterlyScore(scores);
  return {
    ok: true,
    errors,
    normalized: {
      category: text(data.category),
      productsServices: text(data.productsServices),
      periodStart,
      periodEnd,
      orderCount,
      totalAmount,
      areas: text(data.areas)
        .split(/[,;\n]/)
        .map((area) => area.trim())
        .filter(Boolean),
      criteria,
      metrics,
      weightedScore,
      classification: classifyQuarterlyScore(weightedScore),
      strengths: text(data.strengths),
      deficiencies: text(data.deficiencies),
      correctiveActions: text(data.correctiveActions),
      improvementDeadline,
      decision: data.decision,
      additionalNotes: text(data.additionalNotes),
      evaluatedBy: text(data.evaluatedBy),
      reviewedBy: text(data.reviewedBy),
      evaluationDate,
    },
  };
}
