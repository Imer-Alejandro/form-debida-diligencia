import type { Evaluation, ValidationCheck } from "@/lib/types";

export const REQUIRED_DUE_DILIGENCE_CHECK_IDS = [
  "rnc",
  "mercantil",
  "dgii",
  "tss",
  "bank",
  "shareholder",
  "pep",
  "references",
  "permits",
  "conflicts",
] as const;

/**
 * Due-diligence verification must be completed before a supplier can be
 * qualified (risk-scored) or receive a final registration decision.
 *
 * A check is complete when the reviewer selected a result. "N/A" is a valid
 * result, so it counts as complete.
 */
export function missingDueDiligenceChecks(checks: ValidationCheck[] | null | undefined): string[] {
  const providedChecks = Array.isArray(checks) ? checks : [];
  return REQUIRED_DUE_DILIGENCE_CHECK_IDS.filter((id) =>
    !providedChecks.some(
      (check) =>
        check?.id === id &&
        typeof check.result === "string" &&
        check.result.trim().length > 0
    )
  );
}

export function isDueDiligenceComplete(
  checks: ValidationCheck[] | null | undefined
): boolean {
  return missingDueDiligenceChecks(checks).length === 0;
}

/** Whether the evaluation already contains supplier qualification/scoring. */
export function hasSupplierScoring(section12: Evaluation["section12"]): boolean {
  if (section12.redFlag) return true;
  return Object.values(section12.riskCategories ?? {}).some(
    (value) => Number(value) > 0
  );
}

/**
 * The evaluation may be saved as a draft at any time, but supplier
 * qualification (scoring or a positive decision) requires the due-diligence
 * verification first. A rejection may be recorded without completing every
 * check, unless the rejection is based on scoring or a red flag.
 */
export function requiresDueDiligence(
  section12: Evaluation["section12"],
  options: { approvalDecision: boolean }
): boolean {
  return options.approvalDecision || hasSupplierScoring(section12);
}
