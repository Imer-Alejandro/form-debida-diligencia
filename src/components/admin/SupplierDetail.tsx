"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  canApproveException,
  canApproveSupplierRegistration,
  hasAnyRole,
  SUPPLIER_MANAGEMENT_ROLES,
  type AppRole,
} from "@/lib/access";
import { computeRisk, evaluateTriggers } from "@/lib/risk";
import {
  hasSupplierScoring,
  isDueDiligenceComplete,
  missingDueDiligenceChecks,
  REQUIRED_DUE_DILIGENCE_CHECK_IDS,
} from "@/lib/due-diligence";
import { useDict, useI18n } from "@/lib/i18n";
import {
  REQUESTING_AREAS,
  documentCatalog,
  sbcGroupCompanies,
  type DocumentRow,
  type Evaluation,
  type RegistrationRow,
  type RegistrationStatus,
  type SpecializedHistoryEntry,
  type SupplierData,
  isFinalRegistrationDecision,
  isRegistrationApproved,
  isRegistrationPendingFinalApproval,
} from "@/lib/types";
import { emptyEvaluation } from "@/lib/types";
import { cn, formatBytes, formatDate, formatDateTime } from "@/lib/utils";
import { countryName } from "@/lib/countries";
import { criteriaForDepartment } from "@/lib/department-criteria";
import {
  getSlaDurationParts,
  type DepartmentReviewProgress,
} from "@/lib/department-sla";
import { elapsedSeconds, formatElapsedDuration } from "@/lib/process-timing";
import { Badge, Button, Checkbox, Field, Input, Modal, Select, Textarea, type BadgeTone } from "@/components/ui";
import { CHECK_RESULT_TONES, statusTone, riskTone } from "./tones";
import { RiskMatrix } from "./RiskMatrix";
import { SpecializedHistory } from "./SpecializedHistory";
import { SupplierPerformancePanel } from "./SupplierPerformancePanel";
import type { AdmVendorClass } from "@/lib/adm";

type SectionKey =
  | "s1"
  | "s2"
  | "s3"
  | "s4"
  | "s5"
  | "s6"
  | "s7"
  | "s8"
  | "s9"
  | "s10"
  | "s11";

const CHECK_RESULTS = [
  "CONFORME",
  "NO_CONFORME",
  "FAVORABLE",
  "NO_FAVORABLE",
  "ALERTA",
  "NO_IDENTIFICADO",
  "DECLARADO",
  "ESCALADO",
  "N/A",
];

const REVIEW_TYPES = ["INICIAL", "ACTUALIZACION", "EVENTO", "CAMBIO_BANCARIO"];

const DECISION_OPTIONS: RegistrationStatus[] = [
  "APROBADO",
  "APROBADO_CONDICIONES",
  "EN_REVISION",
  "PENDIENTE",
  "RECHAZADO",
];

const INACTIVE_BUTTON =
  "border-navy-800/10 bg-white text-ink-muted hover:border-navy-800/30 hover:text-ink";

const ACTIVE_BUTTON_TONES: Record<BadgeTone, string> = {
  navy: "border-navy-700/40 bg-navy-800/5 text-navy-900 ring-1 ring-navy-700/10",
  gold: "border-amber-600/50 bg-amber-50 text-amber-900 ring-1 ring-amber-600/20",
  green: "border-emerald-500/50 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500/20",
  amber: "border-amber-500/40 bg-amber-50 text-amber-800 ring-1 ring-amber-500/20",
  red: "border-rose-500/50 bg-rose-50 text-rose-700 ring-1 ring-rose-500/20",
  gray: "border-slate-400/50 bg-slate-100 text-slate-700 ring-1 ring-slate-400/20",
  bone: "border-slate-300/70 bg-slate-100 text-slate-700 ring-1 ring-slate-300/40",
  blue: "border-sky-500/50 bg-sky-50 text-sky-700 ring-1 ring-sky-500/20",
  teal: "border-teal-500/50 bg-teal-50 text-teal-800 ring-1 ring-teal-500/20",
};

const TONE_DOT: Record<BadgeTone, string> = {
  navy: "bg-navy-700",
  gold: "bg-amber-600",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-rose-500",
  gray: "bg-slate-400",
  bone: "bg-slate-400",
  blue: "bg-sky-500",
  teal: "bg-teal-600",
};

/** Card skin for each verification-check result tone (keeps the list colorful). */
const CHECK_CARD_STYLES: Record<BadgeTone, { wrap: string; chip: string }> = {
  green: { wrap: "border-emerald-200/80 bg-emerald-50/50", chip: "bg-emerald-600 text-white" },
  teal: { wrap: "border-teal-200/80 bg-teal-50/50", chip: "bg-teal-600 text-white" },
  amber: { wrap: "border-amber-200/80 bg-amber-50/60", chip: "bg-amber-500 text-white" },
  red: { wrap: "border-rose-200/80 bg-rose-50/50", chip: "bg-rose-500 text-white" },
  blue: { wrap: "border-sky-200/80 bg-sky-50/50", chip: "bg-sky-500 text-white" },
  gold: { wrap: "border-amber-300/70 bg-amber-50/70", chip: "bg-amber-600 text-white" },
  gray: { wrap: "border-navy-800/10 bg-bone-50/60", chip: "bg-navy-800/10 text-navy-800" },
  navy: { wrap: "border-navy-700/20 bg-navy-800/5", chip: "bg-navy-800 text-white" },
  bone: { wrap: "border-navy-800/10 bg-bone-50/60", chip: "bg-navy-800/10 text-navy-800" },
};

/** Default skin while a check has not been answered yet. */
const UNEVALUATED_CARD = { wrap: "border-navy-800/10 bg-white", chip: "bg-navy-800/5 text-navy-800" };

function checkResultKey(k: string): string {
  return k === "N/A" ? "NA" : k;
}

export function SupplierDetail({
  reg,
  processTiming,
  docs,
  specializedHistory,
  specializedHistoryUnavailable,
  role,
  departmentReviews,
  departmentReviewLoadError,
  departmentOptions,
  approvalExceptions,
}: {
  reg: RegistrationRow;
  processTiming: {
    invitedAt: string | null;
    purchasingCompletedAt: string | null;
  };
  docs: DocumentRow[];
  specializedHistory: SpecializedHistoryEntry[];
  specializedHistoryUnavailable: boolean;
  role: AppRole;
  departmentReviews: DepartmentReviewProgress[];
  departmentReviewLoadError: boolean;
  departmentOptions: { id: string; name: string }[];
  approvalExceptions: {
    id: number;
    actor_email: string | null;
    reason: string;
    pending_reviews: unknown;
    created_at: string;
  }[];
}) {
  const { t, lang } = useI18n();
  const dict = useDict();
  const router = useRouter();

  const [evaluation, setEvaluation] = useState<Evaluation>(
    reg.evaluation ?? emptyEvaluation()
  );
  const [vendorClasses, setVendorClasses] = useState<AdmVendorClass[]>([]);
  const [vendorClassId, setVendorClassId] = useState(
    reg.data?.section1?.vendorClassId ?? ""
  );
  const [vendorClassName, setVendorClassName] = useState(
    reg.data?.section1?.vendorClassName ?? ""
  );
  const [vendorClassLoading, setVendorClassLoading] = useState(false);
  const [vendorClassSaving, setVendorClassSaving] = useState(false);
  const [vendorClassError, setVendorClassError] = useState(false);
  const [vendorClassErrorStatus, setVendorClassErrorStatus] = useState<number | null>(null);
  const [vendorClassSaved, setVendorClassSaved] = useState(false);
  const [tags, setTags] = useState<string[]>(reg.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState<"eval" | "tags" | null>(null);
  const [draftStatus, setDraftStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [draftDirty, setDraftDirty] = useState(false);
  const [admLoading, setAdmLoading] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [flashKind, setFlashKind] = useState<"success" | "error">("success");
  const [reqLoading, setReqLoading] = useState(false);
  const [reqLink, setReqLink] = useState<string | null>(null);
  const [reqNote, setReqNote] = useState("");
  const [showReq, setShowReq] = useState(false);
  const [reqMail, setReqMail] = useState<"sent" | "failed" | "skipped" | null>(null);
  const [modal, setModal] = useState<SectionKey | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [deactivateAdmOnDelete, setDeactivateAdmOnDelete] = useState(false);
  const [delLoading, setDelLoading] = useState(false);
  const [approvalExceptionReason, setApprovalExceptionReason] = useState("");
  const draftVersionRef = useRef(0);
  const draftQueueRef = useRef<Promise<void>>(Promise.resolve());
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestEvaluationRef = useRef(evaluation);
  const activeTriggers = evaluateTriggers({
    ratings: evaluation.section12.riskCategories ?? {},
    redFlag: evaluation.section12.redFlag,
    estimatedAmount: evaluation.section12.estimatedAnnualAmount,
  });
  const currentRisk = computeRisk(
    evaluation.section12.riskCategories ?? {},
    evaluation.section12.redFlag
  ).level;
  const selectedDepartmentCount = departmentOptions.filter((department) => {
    const triggerKey = {
      FINANCE: "finance",
      LEGAL: "legal",
      TECHNOLOGY: "technology",
    }[department.id] as "finance" | "legal" | "technology" | undefined;
    return Boolean(
      (triggerKey && activeTriggers[triggerKey]) ||
        evaluation.section12.requiredDepartments?.includes(department.id)
    );
  }).length;
  const canSendDepartmentRequests = hasAnyRole(
    role,
    SUPPLIER_MANAGEMENT_ROLES
  );
  const canEditVendorCategory = hasAnyRole(role, [
    ...SUPPLIER_MANAGEMENT_ROLES,
    "MANAGEMENT",
  ]);
  const canDeleteSupplier = hasAnyRole(role, ["ADMIN", "MANAGEMENT"]);
  const canPrepareRegistration = hasAnyRole(role, SUPPLIER_MANAGEMENT_ROLES);
  const canConfirmRegistration = canApproveSupplierRegistration(role);
  const pendingFinalApproval = isRegistrationPendingFinalApproval(reg.status);
  const dueDiligenceComplete = isDueDiligenceComplete(evaluation.section12.checks);
  const missingChecks = missingDueDiligenceChecks(evaluation.section12.checks);
  useEffect(() => {
    if (!canEditVendorCategory) return;
    let active = true;
    const loadVendorClasses = async () => {
      setVendorClassLoading(true);
      setVendorClassError(false);
      setVendorClassErrorStatus(null);
      try {
        const response = await fetch("/api/admin/adm/vendor-classes", {
          cache: "no-store",
        });
        const result = (await response.json().catch(() => null)) as {
          vendorClasses?: AdmVendorClass[];
          admStatus?: number;
        } | null;
        if (!response.ok || !result?.vendorClasses) {
          if (active) setVendorClassErrorStatus(result?.admStatus ?? null);
          throw new Error("vendor_classes_load_failed");
        }
        if (active) setVendorClasses(result.vendorClasses);
      } catch {
        if (active) setVendorClassError(true);
      } finally {
        if (active) setVendorClassLoading(false);
      }
    };
    void loadVendorClasses();
    return () => {
      active = false;
    };
  }, [canEditVendorCategory]);

  const saveVendorCategory = async (nextId: string) => {
    const selected = vendorClasses.find((vendorClass) => vendorClass.id === nextId);
    if (!selected) {
      setVendorClassError(true);
      return;
    }

    const previousId = vendorClassId;
    const previousName = vendorClassName;
    setVendorClassId(selected.id);
    setVendorClassError(false);
    setVendorClassErrorStatus(null);
    setVendorClassSaved(false);
    setVendorClassSaving(true);
    try {
      const response = await fetch("/api/admin/adm/vendor-classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrationId: reg.id,
          vendorClassId: selected.id,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        ok?: boolean;
        admStatus?: number;
      } | null;
      if (!response.ok || !result?.ok) {
        setVendorClassErrorStatus(result?.admStatus ?? null);
        throw new Error("vendor_class_save_failed");
      }
      setVendorClassName(selected.name);
      setVendorClassSaved(true);
      router.refresh();
    } catch {
      setVendorClassId(previousId);
      setVendorClassName(previousName);
      setVendorClassError(true);
    } finally {
      setVendorClassSaving(false);
    }
  };
  const pendingDepartmentReviews = departmentReviews.filter(
    (review) => review.status !== "COMPLETED"
  );
  const approvalDecision = isRegistrationApproved(
    evaluation.section13.decision
  );
  const finalDecisionSelected = isFinalRegistrationDecision(
    evaluation.section13.decision
  );
  const hasPendingApprovalReviews =
    approvalDecision &&
    (departmentReviewLoadError || pendingDepartmentReviews.length > 0);
  const approvalExceptionReady =
    canApproveException(role) && approvalExceptionReason.trim().length >= 10;
  const approvalPermissionMissing =
    !canPrepareRegistration && !canConfirmRegistration;
  /** Purchasing prepares the file; the final sign-off belongs to the manager. */
  const awaitingFinalApproval = approvalDecision && !canConfirmRegistration;
  const canConfirmRejection =
    evaluation.section13.decision !== "RECHAZADO" ||
    canPrepareRegistration ||
    canConfirmRegistration;
  const dueDiligenceMissing =
    (approvalDecision || hasSupplierScoring(evaluation.section12)) &&
    !dueDiligenceComplete;
  const decisionBlocked =
    !finalDecisionSelected ||
    dueDiligenceMissing ||
    departmentReviewLoadError ||
    (hasPendingApprovalReviews && !approvalExceptionReady) ||
    approvalPermissionMissing ||
    !canConfirmRejection;
  const decisionBlockHint = departmentReviewLoadError
    ? t("admin.detail.departmentReviewStatusUnavailable")
    : !finalDecisionSelected
    ? t("admin.detail.finalDecisionRequired")
    : dueDiligenceMissing
      ? t("admin.detail.dueDiligenceRequired").replace(
          "{missing}",
          String(missingChecks.length)
        )
      : approvalPermissionMissing || !canConfirmRejection
        ? t("admin.detail.approvalPermissionRequired")
        : hasPendingApprovalReviews &&
            canApproveException(role) &&
            !approvalExceptionReady
          ? t("admin.detail.approvalReasonRequired")
          : hasPendingApprovalReviews
            ? t("admin.detail.waitForDepartmentReviews")
            : t("admin.detail.finalDecisionRequired");

  const flashRef = useRef<number | null>(null);
  const notify = (
    msg: string,
    kind: "success" | "error" = "success",
    reset?: () => void
  ) => {
    if (flashRef.current) window.clearTimeout(flashRef.current);
    setFlash(msg);
    setFlashKind(kind);
    reset?.();
    flashRef.current = window.setTimeout(() => {
      setFlash(null);
      router.refresh();
    }, 8000);
  };

  const persistEvaluationDraft = useCallback((
    snapshot: Evaluation,
    version: number
  ): Promise<boolean> => {
    const task = draftQueueRef.current.then(async () => {
      if (version === draftVersionRef.current) setDraftStatus("saving");
      const response = await fetch("/api/admin/evaluation/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: reg.id, evaluation: snapshot }),
      });
      if (!response.ok) throw new Error("draft_save_failed");
      if (version === draftVersionRef.current) {
        setDraftStatus("saved");
        setDraftDirty(false);
      }
    });
    draftQueueRef.current = task.catch(() => {});

    return task.then(
      () => true,
      () => {
        if (version === draftVersionRef.current) setDraftStatus("error");
        return false;
      }
    );
  }, [reg.id]);

  useEffect(() => {
    latestEvaluationRef.current = evaluation;
  }, [evaluation]);

  useEffect(() => {
    if (!draftDirty) return;

    const version = draftVersionRef.current;
    const snapshot = evaluation;
    const timer = setTimeout(() => {
      if (draftTimerRef.current === timer) draftTimerRef.current = null;
      void persistEvaluationDraft(snapshot, version);
    }, 700);
    draftTimerRef.current = timer;

    return () => {
      clearTimeout(timer);
      if (draftTimerRef.current === timer) draftTimerRef.current = null;
    };
  }, [evaluation, draftDirty, persistEvaluationDraft]);

  useEffect(() => {
    if (
      !departmentReviews.some(
        (review) =>
          review.status !== "COMPLETED" && review.status !== "CANCELLED"
      )
    ) {
      return;
    }
    const timer = window.setInterval(() => router.refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [departmentReviews, router]);

  const flushEvaluationDraft = async () => {
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    await draftQueueRef.current;
    if (!draftDirty && draftStatus !== "error") return true;
    return persistEvaluationDraft(
      latestEvaluationRef.current,
      draftVersionRef.current
    );
  };

  const patchEval = (fn: (e: Evaluation) => Evaluation) => {
    draftVersionRef.current += 1;
    setDraftDirty(true);
    setDraftStatus("idle");
    setEvaluation((prev) => fn(prev));
  };

  const saveEvaluation = async (dispatchDepartmentRequests = false) => {
    if (!dispatchDepartmentRequests && decisionBlocked) return;

    if (
      dispatchDepartmentRequests &&
      !window.confirm(t("admin.detail.confirmSendDepartmentRequests"))
    ) {
      return;
    }

    const missingDepartmentReason = (
      evaluation.section12.requiredDepartments ?? []
    ).find((departmentId) => {
      const triggerKey = {
        FINANCE: "finance",
        LEGAL: "legal",
        TECHNOLOGY: "technology",
      }[departmentId] as "finance" | "legal" | "technology" | undefined;
      if (triggerKey && activeTriggers[triggerKey]) return false;
      return (
        (evaluation.section12.departmentReasons?.[departmentId]?.trim().length ??
          0) < 10
      );
    });
    if (missingDepartmentReason) {
      const departmentName =
        departmentOptions.find(
          (department) => department.id === missingDepartmentReason
        )?.name ?? missingDepartmentReason;
      notify(
        t("admin.detail.departmentReasonRequired").replace(
          "{department}",
          departmentName
        )
      );
      return;
    }

    setSaving("eval");
    try {
      const draftSaved = await flushEvaluationDraft();
      if (dispatchDepartmentRequests && !draftSaved) {
        notify(t("admin.detail.saveEvaluationFailed"));
        return;
      }
      const res = await fetch("/api/admin/evaluation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: reg.id,
          evaluation,
          approvalExceptionReason: approvalExceptionReason.trim() || undefined,
          dispatchDepartmentRequests,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        diagnosticCode?: string | null;
        diagnosticDetail?: string;
        stage?: string;
        department?: string;
        status?: string;
        missingChecks?: string[];
        adm?: { ok?: boolean; action?: string; error?: string; message?: string };
        sharepoint?: { ok?: boolean; error?: string } | null;
        departments?: string[];
        departmentRequests?: {
          department: string;
          status: "sent" | "failed" | "not_configured";
          accountStatus?: "ready" | "failed" | "role_conflict" | "not_configured";
        }[];
      };
      if (!res.ok) {
        if (res.status >= 500) {
          console.error("Evaluation request failed:", {
            status: res.status,
            error: data.error,
            stage: data.stage,
            diagnosticCode: data.diagnosticCode,
          });
        }
        const departmentName = departmentOptions.find(
          (department) => department.id === data.department
        )?.name ?? data.department ?? "";
        const errorMessage =
          data.error === "department_reviews_pending"
            ? t("admin.detail.departmentReviewRequestsDispatched")
                .replace(
                  "{sent}",
                  String(
                    data.departmentRequests?.filter(
                      (request) => request.status === "sent"
                    ).length ?? 0
                  )
                )
                .replace(
                  "{failed}",
                  String(
                    data.departmentRequests?.filter(
                      (request) => request.status === "failed"
                    ).length ?? 0
                  )
                )
                .replace(
                  "{notConfigured}",
                  String(
                    data.departmentRequests?.filter(
                      (request) => request.status === "not_configured"
                    ).length ?? 0
                  )
                )
            : data.error === "department_reviews_not_created"
              ? t("admin.detail.departmentReviewsNotCreated")
              : data.error === "department_reviews_already_dispatched"
                ? t("admin.detail.departmentReviewsAlreadyDispatched")
                : data.error === "department_reason_required"
                  ? t("admin.detail.departmentReasonRequired").replace(
                      "{department}",
                      departmentName
                    )
                  : data.error === "invalid_department"
                    ? t("admin.detail.invalidDepartment").replace(
                        "{department}",
                        departmentName
                      )
                    : data.error === "supplier_already_approved"
                      ? t("admin.detail.supplierAlreadyApproved")
                      : data.error === "due_diligence_incomplete"
                        ? t("admin.detail.dueDiligenceRequired").replace(
                            "{missing}",
                            String(
                              data.missingChecks?.length ??
                                missingChecks.length
                            )
                          )
                      : data.error === "final_decision_required"
                        ? t("admin.detail.finalDecisionRequired")
                        : data.error === "approval_not_confirmed"
                          ? t("admin.detail.approvalNotConfirmed")
                          : data.error === "evaluation_save_failed" ||
                              data.error === "db"
                            ? t("admin.detail.evaluationSaveFailed")
                            : t("admin.detail.saveEvaluationFailed");
        const diagnostic =
          data.stage
            ? ` ${t("admin.detail.evaluationSaveDiagnostic")
                .replace("{stage}", data.stage)
                .replace("{code}", data.diagnosticCode ?? "n/a")
                .replace("{detail}", data.diagnosticDetail ?? "")}`
            : "";
        notify(
          `${
            data.error === "evaluation_status_not_updated"
              ? t("admin.detail.evaluationStatusNotUpdated")
              : errorMessage
          }${diagnostic}`,
          "error"
        );
        return;
      }
      if (dispatchDepartmentRequests) {
        router.refresh();
        const requests = data.departmentRequests ?? [];
        if (requests.length === 0) {
          notify(t("admin.detail.noDepartmentRequestsToSend"));
          return;
        }
        const counts = {
          sent: requests.filter((request) => request.status === "sent").length,
          failed: requests.filter((request) => request.status === "failed").length,
          notConfigured: requests.filter(
            (request) => request.status === "not_configured"
          ).length,
          failedDepartments: requests
            .filter((request) => request.status === "failed")
            .map((request) => request.department)
            .join(", ") || "—",
          notConfiguredDepartments: requests
            .filter((request) => request.status === "not_configured")
            .map((request) => request.department)
            .join(", ") || "—",
          accessIssues: requests.filter(
            (request) =>
              (request.status === "sent" || request.status === "failed") &&
              request.accountStatus !== undefined &&
              request.accountStatus !== "ready"
          ).length,
          accessIssueDepartments: requests
            .filter(
              (request) =>
                (request.status === "sent" || request.status === "failed") &&
                request.accountStatus !== undefined &&
                request.accountStatus !== "ready"
            )
            .map((request) => request.department)
            .join(", ") || "—",
        };
        notify(
          t("admin.detail.departmentRequestsResult")
            .replace("{sent}", String(counts.sent))
            .replace("{failed}", String(counts.failed))
            .replace("{notConfigured}", String(counts.notConfigured))
            .replace("{notConfiguredDepartments}", counts.notConfiguredDepartments)
            .replace("{failedDepartments}", counts.failedDepartments)
            .replace("{accessIssues}", String(counts.accessIssues))
            .replace("{accessIssueDepartments}", counts.accessIssueDepartments)
        );
        return;
      }
      setApprovalExceptionReason("");
      const message =
        data.status === "PENDIENTE_APROBACION"
          ? t("admin.detail.sentForFinalApproval")
          : admFlash(data.adm) ??
            (data.sharepoint?.ok === false
              ? t("admin.detail.sharepointFolderLinkFailed")
              : t("admin.detail.savedEvaluation"));
      notify(
        message,
        data.adm?.ok === false ? "error" : "success"
      );
    } catch {
      notify(t("admin.detail.evaluationSaveFailed"), "error");
    } finally {
      setSaving(null);
    }
  };

  const admFlash = (
    adm?: { ok?: boolean; action?: string; error?: string; message?: string }
  ): string | null => {
    if (!adm) return null;
    if (adm.ok === false) {
      if (adm.error === "adm_vendor_unverified") {
        return t("admin.detail.admSyncUnverified");
      }
      return adm.message
        ? `${t("admin.detail.admSyncFailed")} ${adm.message}`
        : t("admin.detail.admSyncFailed");
    }
    switch (adm.action) {
      case "created":
        return t("admin.detail.admSyncCreated");
      case "updated":
        return t("admin.detail.admSyncUpdated");
      case "deactivated":
        return t("admin.detail.admSyncDeactivated");
      case "rejected_not_in_adm":
        return t("admin.detail.admSyncRejectedNotFound");
      case "skipped_not_configured":
        return t("admin.detail.admSyncNotConfigured");
      case "skipped_no_tax_id":
        return t("admin.detail.admSyncNoTaxId");
      case "skipped_no_name":
        return t("admin.detail.admSyncNoName");
      default:
        return null;
    }
  };

  const saveTags = async () => {
    setSaving("tags");
    const res = await fetch("/api/admin/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: reg.id, tags }),
    });
    setSaving(null);
    if (res.ok) notify(t("admin.detail.tagsSaved"));
  };

  const addTag = () => {
    const v = tagInput.trim();
    if (!v || tags.includes(v)) return;
    setTags([...tags, v]);
    setTagInput("");
  };

  const deactivateAdm = async () => {
    if (!window.confirm(t("admin.detail.admDeactivateConfirm"))) return;
    setAdmLoading(true);
    const res = await fetch("/api/admin/adm/vendor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: reg.id }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setAdmLoading(false);
    if (res.ok) {
      notify(t("admin.detail.admDeactivateOk"));
      return;
    }
    notify(
      data.error === "adm_not_found"
        ? t("admin.detail.admDeactivateNotFound")
        : data.error === "adm_not_configured"
          ? t("admin.detail.admDeactivateNotConfigured")
          : data.error === "no_tax_id"
            ? t("admin.detail.admDeactivateNoTaxId")
            : t("admin.detail.admDeactivateFailed")
    );
  };

  const deleteSupplier = async () => {
    setDelLoading(true);
    const res = await fetch("/api/admin/suppliers/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: reg.id, deactivateAdm: deactivateAdmOnDelete }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      setShowDelete(false);
      router.push("/admin/suppliers");
      router.refresh();
      return;
    }
    setDelLoading(false);
    notify(
      data.error === "adm_not_configured"
        ? t("admin.detail.deleteAdmNotConfigured")
        : data.error === "no_tax_id"
          ? t("admin.detail.deleteAdmNoTaxId")
          : data.error === "adm_delete_failed"
            ? t("admin.detail.deleteAdmFailed")
            : t("admin.detail.deleteFailed")
    );
  };

  const requestChanges = async () => {
    setReqLoading(true);
    const res = await fetch("/api/admin/request-changes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: reg.id, note: reqNote }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      url?: string;
      emailStatus?: "sent" | "failed" | "skipped";
    };
    setReqLoading(false);
    if (!res.ok || !data.url) return;
    setReqLink(data.url);
    const mail = data.emailStatus ?? "skipped";
    setReqMail(mail);
    setShowReq(false);
    notify(
      mail === "sent"
        ? t("admin.detail.requestMailSent")
        : mail === "failed"
          ? t("admin.detail.requestMailFailed")
          : t("admin.detail.requestMailSkipped")
    );
  };

  const data = reg.data as SupplierData;
  const csv = (s: string) => s.trim() || "—";

  const checkedByRef: Record<string, { note?: string }> = {};
  for (const d of data.section9?.documents ?? []) {
    if (d.checked) checkedByRef[d.ref] = { note: d.note };
  }
  const docRefs = Object.keys(checkedByRef);
  const pendingDocs = docRefs.filter((ref) => !docs.some((d) => d.ref === ref));
  const signatureDoc = docs.find((d) => d.ref === "FIRMA");
  const supplierWaiting = ["BORRADOR", "SOLICITUD_CAMBIOS"].includes(reg.status);
  const purchasingWaiting = ["PENDIENTE", "EN_REVISION"].includes(reg.status);
  const supplierElapsed = elapsedSeconds(
    processTiming.invitedAt,
    reg.submitted_at ?? (supplierWaiting ? null : undefined)
  );
  const purchasingElapsed = elapsedSeconds(
    reg.submitted_at,
    processTiming.purchasingCompletedAt ?? (purchasingWaiting ? null : undefined)
  );
  const formatTimestamp = (value: string | null) => formatDateTime(value, lang);

  const resultCounts: Partial<Record<string, number>> = {};
  for (const c of evaluation.section12.checks) {
    resultCounts[c.result] = (resultCounts[c.result] ?? 0) + 1;
  }

  return (
    <div>
      <Link
        href="/admin/suppliers"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-900 transition-colors mb-3"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        <span>{t("admin.detail.back")}</span>
      </Link>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {data.section1.commercialName || data.section1.legalName || "—"}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-700">{reg.reference_no}</span>
              <span>{csv(data.section1.taxId)}</span>
              <span>{csv(data.section1.provinceCountry)}</span>
              <span>{formatDate(reg.submitted_at ?? reg.created_at)}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/suppliers/${reg.id}/docs`}
              className="inline-flex items-center gap-2 rounded-lg border border-navy-800/15 bg-white px-3 py-2 text-xs font-semibold text-navy-800 transition-colors hover:bg-bone-50"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="8" y1="13" x2="16" y2="13" />
                <line x1="8" y1="17" x2="16" y2="17" />
              </svg>
              {t("admin.detail.viewerTitle")} ({docs.length})
            </Link>
            {canDeleteSupplier && (
              <Button
                size="sm"
                variant="danger"
                type="button"
                title={`${t("admin.detail.deleteZoneTitle")}: ${t("admin.detail.deleteZoneNote")}`}
                aria-label={`${t("admin.detail.deleteZoneTitle")}: ${t("admin.detail.deleteSupplier")}`}
                onClick={() => setShowDelete(true)}
              >
                {t("admin.detail.deleteSupplier")}
              </Button>
            )}
            <Badge tone={riskTone(reg.risk_level)} withDot>{t(`risk.${reg.risk_level}` as never)}</Badge>
            <Badge tone={statusTone(reg.status)} withDot>{t(`statuses.${reg.status}` as never)}</Badge>
          </div>
        </div>

        <section className="mt-5 border-t border-slate-100 pt-4">
          <h2 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {t("admin.detail.processTimingTitle")}
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <p className="text-xs font-semibold text-slate-700">{t("admin.detail.supplierStage")}</p>
              <p className="mt-2 text-xs text-slate-600">
                {t("admin.detail.stageStart")}: {formatTimestamp(processTiming.invitedAt)}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {t("admin.detail.stageEnd")}: {reg.submitted_at
                  ? formatTimestamp(reg.submitted_at)
                  : supplierWaiting
                    ? t("admin.detail.stageInProgress")
                    : t("admin.detail.stageNotStarted")}
              </p>
              <p className="mt-2 text-xs font-semibold text-slate-800">
                {t("admin.detail.duration")}: {formatElapsedDuration(supplierElapsed, lang)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <p className="text-xs font-semibold text-slate-700">{t("admin.detail.purchasingStage")}</p>
              <p className="mt-2 text-xs text-slate-600">
                {t("admin.detail.stageStart")}: {formatTimestamp(reg.submitted_at)}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {t("admin.detail.stageEnd")}: {processTiming.purchasingCompletedAt
                  ? formatTimestamp(processTiming.purchasingCompletedAt)
                  : purchasingWaiting
                    ? t("admin.detail.stageInProgress")
                    : t("admin.detail.stageNotStarted")}
              </p>
              <p className="mt-2 text-xs font-semibold text-slate-800">
                {t("admin.detail.duration")}: {formatElapsedDuration(purchasingElapsed, lang)}
              </p>
            </div>
          </div>
        </section>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {t("admin.detail.tagsTitle")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 border border-slate-200/70 px-3 py-1 text-xs font-medium text-slate-700"
              >
                {tag}
                <button
                  onClick={() => setTags(tags.filter((x) => x !== tag))}
                  className="text-slate-400 hover:text-rose-600 transition-colors"
                  aria-label="Quitar"
                >
                  ×
                </button>
              </span>
            ))}
            <div className="flex items-center gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder={t("admin.detail.tagPlaceholder")}
                className="h-9 w-44 text-[13px]"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={(e) => {
                  e.preventDefault();
                  addTag();
                }}
                disabled={!tagInput.trim()}
                type="button"
              >
                {t("admin.detail.addTag")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void saveTags()} disabled={saving === "tags"} type="button">
                {saving === "tags" ? t("common.saving") : t("common.save")}
              </Button>
            </div>
          </div>
        </div>

        {isRegistrationApproved(reg.status) && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {t("admin.detail.admTitle")}
            </p>
            <p className="mb-3 text-[12px] text-slate-500">{t("admin.detail.admDeactivateNote")}</p>
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => void deactivateAdm()}
              disabled={admLoading}
            >
              {admLoading ? t("common.loading") : t("admin.detail.admDeactivate")}
            </Button>
          </div>
        )}
      </div>

      {flash && (
        <div
          className={cn(
            "fixed bottom-4 right-4 z-[100] max-w-[min(32rem,calc(100vw-2rem))] rounded-xl border px-4 py-3 text-[13px] font-semibold shadow-lg",
            flashKind === "error"
              ? "border-danger/30 bg-white text-danger"
              : "border-success/30 bg-white text-success"
          )}
          role={flashKind === "error" ? "alert" : "status"}
          aria-live={flashKind === "error" ? "assertive" : "polite"}
        >
          {flash}
        </div>
      )}

      <Modal
        open={showDelete}
        onClose={() => {
          if (!delLoading) setShowDelete(false);
        }}
        title={t("admin.detail.deleteTitle")}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed text-slate-600">
            {t("admin.detail.deleteWarning")}
          </p>
          <Checkbox
            checked={deactivateAdmOnDelete}
            onChange={setDeactivateAdmOnDelete}
            disabled={delLoading}
            label={
              <span>
                <span className="block">{t("admin.detail.deleteAdmOption")}</span>
                <span className="mt-0.5 block text-[12px] text-slate-500">
                  {t("admin.detail.deleteAdmOptionNote")}
                </span>
              </span>
            }
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => setShowDelete(false)}
              disabled={delLoading}
            >
              {t("admin.detail.deleteCancel")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              type="button"
              onClick={() => void deleteSupplier()}
              disabled={delLoading}
            >
              {delLoading ? t("common.loading") : t("admin.detail.deleteConfirm")}
            </Button>
          </div>
        </div>
      </Modal>

      <div className="mt-5 space-y-5">
        <SupplierPerformancePanel
          registrationId={reg.id}
          company={data.section1.commercialName || data.section1.legalName || ""}
          taxId={data.section1.taxId || reg.tax_id}
          reference={reg.reference_no}
          canManage={hasAnyRole(role, SUPPLIER_MANAGEMENT_ROLES)}
          canAssess={isRegistrationApproved(reg.status)}
        />

        {/* 360° summary — each card opens a detail modal */}
        <SectionCards
          data={data}
          docs={docs}
          pendingDocs={pendingDocs}
          onOpen={(k) => setModal(k)}
        />

        {/* Documents & evaluation */}
        <div className="space-y-5">
          <section className="rounded-2xl border border-navy-800/10 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[15px] font-semibold text-navy-900">
                {t("admin.detail.documents")}
              </h2>
              {docs.length > 0 && (
                <Link
                  href={`/admin/suppliers/${reg.id}/docs`}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-navy-700 underline decoration-navy-700/30 underline-offset-2 transition-colors hover:decoration-navy-700"
                >
                  {t("admin.detail.openViewer")} →
                </Link>
              )}
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-navy-800/10 bg-bone-50 px-2.5 py-1 font-medium text-ink">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  {t("docs.attachedCount", { n: String(docs.length) })}
                </span>
                {pendingDocs.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/5 px-2.5 py-1 font-medium text-warning">
                    <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                    {t("docs.pendingCount", { n: String(pendingDocs.length) })}
                  </span>
                )}
              </div>

            {docRefs.length === 0 && (
              <p className="mt-3 text-[13px] text-ink-muted">{t("admin.detail.noDocuments")}</p>
            )}

            <ul className="mt-3 space-y-2.5">
              {docRefs.map((ref) => {
                const meta = documentCatalog.find((d) => d.ref === ref);
                const note = checkedByRef[ref as keyof typeof checkedByRef]?.note ?? "";
                const files = docs.filter((d) => d.ref === ref);
                const pending = files.length === 0;
                return (
                  <li
                    key={ref}
                    className={cn(
                      "rounded-xl border transition-colors",
                      pending ? "border-dashed border-warning/40 bg-warning/5" : "border-navy-800/10 bg-white"
                    )}
                  >
                    <details className="group">
                    <summary
                      className={cn(
                        "flex list-none items-start justify-between gap-3 px-3 py-3 transition-colors [&::-webkit-details-marker]:hidden",
                        files.length > 0 ? "cursor-pointer hover:bg-bone-50/60" : "cursor-default"
                      )}
                    >
                    <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="grid h-7 w-8 shrink-0 place-items-center rounded-lg bg-navy-800 text-[11px] font-bold text-white">
                          {ref}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] leading-snug text-ink">
                            {dict.s9.docDescriptions[ref as keyof typeof dict.s9.docDescriptions] ?? meta?.appliesTo ?? ref}
                          </p>
                          {note && <p className="mt-0.5 text-[11.5px] text-ink-muted">{note}</p>}
                        </div>
                      </div>
                      <Badge tone={pending ? "amber" : "green"}>
                        {pending ? t("docs.pending") : t("docs.uploaded")}
                      </Badge>
                      {files.length > 0 && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-1 h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" aria-hidden>
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      )}
                    </div>
                    </summary>

                    {files.length > 0 && (
                      <ul className="mt-2.5 space-y-1.5">
                        {files.map((doc) => (
                          <li key={doc.id}>
                            <div className="flex items-center gap-1 rounded-lg border border-navy-800/10 px-2.5 py-2 transition-colors hover:bg-bone-50">
                              <a
                                href={doc.url}
                                target="_blank"
                                rel="noreferrer"
                                className="flex min-w-0 flex-1 items-center gap-2.5"
                              >
                                <span className="grid h-6 w-9 shrink-0 place-items-center rounded-md bg-navy-50 text-[9.5px] font-bold uppercase tracking-wide text-navy-700">
                                  {fileExt(doc.file_name)}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[12.5px] font-medium text-ink">
                                    {doc.file_name}
                                  </span>
                                  <span className="text-[11px] text-ink-muted">
                                    {formatBytes(doc.file_size)} · {formatDate(doc.created_at)}
                                  </span>
                                </span>
                              </a>
                              <a
                                href={`/api/admin/doc/${reg.id}/${doc.id}?dl=1`}
                                title={t("admin.detail.download")}
                                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-navy-800/5 hover:text-navy-800"
                              >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                  <polyline points="7 10 12 15 17 10" />
                                  <line x1="12" y1="15" x2="12" y2="3" />
                                </svg>
                              </a>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="overflow-hidden rounded-2xl border border-navy-800/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-navy-800/10 bg-bone-50/70 px-5 py-4">
              <div className="min-w-0">
                <h2 className="font-display text-[15px] font-semibold text-navy-900">
                  {t("admin.detail.evaluationTitle")}
                </h2>
                <p className="mt-0.5 text-[12px] text-ink-muted">
                  {t("admin.detail.section12")} · {t("admin.detail.section13")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={riskTone(currentRisk)} withDot>
                  {t(`risk.${currentRisk}` as never)}
                </Badge>
                <Badge tone={statusTone(evaluation.section13.decision || "PENDIENTE")} withDot>
                  {t(`admin.detail.decisions.${evaluation.section13.decision || "PENDIENTE"}` as never)}
                </Badge>
                <span
                  className="text-xs text-ink-muted"
                  role="status"
                  aria-live="polite"
                >
                  {draftStatus === "saving"
                    ? t("admin.detail.autosavingEvaluation")
                    : draftStatus === "saved"
                      ? t("admin.detail.autosavedEvaluation")
                      : draftStatus === "error"
                        ? t("admin.detail.autosaveEvaluationFailed")
                        : ""}
                </span>
              </div>
            </div>

            <div className="space-y-7 p-5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-navy-800 font-mono text-[11px] font-bold text-white">
                    1
                  </span>
                  <h3 className="font-display text-[14px] font-semibold text-navy-900">
                    {t("admin.detail.section12")}
                  </h3>
                </div>

                <div className="mt-4 flex flex-col gap-3">
                <Accordion title={t("admin.detail.requestData")} className="order-1">
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Field label={t("admin.detail.requestingCompany")}>
                    <Select
                      value={evaluation.section12.requestingCompany}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section12: { ...ev.section12, requestingCompany: e.target.value } }))}
                    >
                      <option value="">—</option>
                      {evaluation.section12.requestingCompany &&
                        !sbcGroupCompanies.includes(evaluation.section12.requestingCompany) && (
                          <option value={evaluation.section12.requestingCompany}>
                            {evaluation.section12.requestingCompany}
                          </option>
                        )}
                      {sbcGroupCompanies.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("admin.detail.requestingArea")}>
                    <Select
                      value={evaluation.section12.requestingArea}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section12: { ...ev.section12, requestingArea: e.target.value } }))}
                    >
                      <option value="">—</option>
                      {evaluation.section12.requestingArea &&
                        !REQUESTING_AREAS.includes(evaluation.section12.requestingArea) && (
                          <option value={evaluation.section12.requestingArea}>
                            {evaluation.section12.requestingArea}
                          </option>
                        )}
                      {REQUESTING_AREAS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("admin.detail.vendorCategory")} required={false}>
                    {canEditVendorCategory ? (
                      <Select
                        value={vendorClassId}
                        disabled={vendorClassLoading || vendorClassSaving || vendorClasses.length === 0}
                        onChange={(event) => void saveVendorCategory(event.target.value)}
                        aria-label={t("admin.detail.vendorCategory")}
                      >
                        <option value="">
                          {vendorClassLoading
                            ? t("common.loading")
                            : t("admin.detail.vendorCategorySelect")}
                        </option>
                        {vendorClassId &&
                          vendorClassName &&
                          !vendorClasses.some((vendorClass) => vendorClass.id === vendorClassId) && (
                            <option value={vendorClassId}>{vendorClassName}</option>
                          )}
                        {vendorClasses.map((vendorClass) => (
                          <option key={vendorClass.id} value={vendorClass.id}>
                            {vendorClass.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <p className="min-h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                        {vendorClassName || vendorClassId || t("admin.detail.vendorCategoryMissing")}
                      </p>
                    )}
                    {vendorClassError && (
                      <p className="mt-1 text-xs text-danger" role="alert">
                        {vendorClassErrorStatus !== null
                          ? t("admin.detail.vendorCategoryAdmError", {
                              status: vendorClassErrorStatus,
                            })
                          : t("admin.detail.vendorCategoryError")}
                      </p>
                    )}
                    {vendorClassSaved && (
                      <p className="mt-1 text-xs text-emerald-700" role="status">
                        {t("admin.detail.vendorCategorySaved")}
                      </p>
                    )}
                  </Field>
                  <Field label={t("admin.detail.estimatedAnnualAmount")}>
                    <Input
                      value={evaluation.section12.estimatedAnnualAmount}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section12: { ...ev.section12, estimatedAnnualAmount: e.target.value } }))}
                    />
                  </Field>
                  <Field label={t("admin.detail.reviewType")}>
                    <Select
                      value={evaluation.section12.reviewType}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section12: { ...ev.section12, reviewType: e.target.value } }))}
                    >
                      {REVIEW_TYPES.map((rt) => (
                        <option key={rt} value={rt}>
                          {t(`admin.detail.reviewTypes.${rt}` as never)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                </Accordion>

                <Accordion title={t("admin.detail.riskEvaluation")} className="order-3">
                  <RiskMatrix evaluation={evaluation} onChange={patchEval} />
                </Accordion>

                <Accordion title={t("admin.detail.departmentReviews")} className="order-5">
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-ink-muted">
                      {t("admin.detail.departmentReviewHelp")}
                    </p>
                    {departmentOptions.map((department) => {
                      const triggerKey = {
                        FINANCE: "finance",
                        LEGAL: "legal",
                        TECHNOLOGY: "technology",
                      }[department.id] as "finance" | "legal" | "technology" | undefined;
                      const automatic = triggerKey
                        ? activeTriggers[triggerKey]
                        : false;
                      const selected =
                        automatic ||
                        (evaluation.section12.requiredDepartments ?? []).includes(
                          department.id
                        );
                      return (
                        <div
                          key={department.id}
                          className="rounded-xl border border-slate-200 p-3"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Checkbox
                              label={department.name}
                              checked={selected}
                              disabled={automatic}
                              onChange={(checked) =>
                                patchEval((ev) => {
                                  const current = new Set(
                                    ev.section12.requiredDepartments ?? []
                                  );
                                  if (checked) current.add(department.id);
                                  else current.delete(department.id);
                                  return {
                                    ...ev,
                                    section12: {
                                      ...ev.section12,
                                      requiredDepartments: [...current],
                                    },
                                  };
                                })
                              }
                            />
                            {automatic && (
                              <span className="text-xs font-normal text-teal-700">
                                {t("admin.detail.departmentTriggered")}
                              </span>
                            )}
                          </div>
                          {selected && !automatic && (
                            <Textarea
                              className="mt-2"
                              rows={2}
                              required
                              maxLength={1000}
                              value={
                                evaluation.section12.departmentReasons?.[
                                  department.id
                                ] ?? ""
                              }
                              placeholder={t("admin.detail.departmentReason")}
                              onChange={(e) =>
                                patchEval((ev) => ({
                                  ...ev,
                                  section12: {
                                    ...ev.section12,
                                    departmentReasons: {
                                      ...ev.section12.departmentReasons,
                                      [department.id]: e.target.value,
                                    },
                                  },
                                }))
                              }
                            />
                          )}
                        </div>
                      );
                    })}
                    {canSendDepartmentRequests &&
                      selectedDepartmentCount > 0 && (
                        <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4">
                          <p className="text-xs leading-relaxed text-teal-900">
                            {t("admin.detail.departmentDispatchHelp")}
                          </p>
                          <Button
                            className="mt-3"
                            size="sm"
                            variant="secondary"
                            disabled={saving === "eval"}
                            onClick={() => void saveEvaluation(true)}
                          >
                            {saving === "eval"
                              ? t("common.saving")
                              : t("admin.detail.sendDepartmentRequests").replace(
                                  "{count}",
                                  String(selectedDepartmentCount)
                                )}
                          </Button>
                        </div>
                      )}
                    {(departmentReviewLoadError ||
                      departmentReviews.length > 0 ||
                      selectedDepartmentCount > 0) && (
                      <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <div>
                          <h4 className="text-sm font-semibold text-navy-900">
                            {t("admin.detail.departmentReviewProgressTitle")}
                          </h4>
                          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                            {t("admin.detail.departmentReviewProgressHelp")}
                          </p>
                        </div>
                        {departmentReviewLoadError ? (
                          <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                            {t("admin.detail.departmentReviewStatusUnavailable")}
                          </p>
                        ) : departmentReviews.length === 0 ? (
                          <p className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-ink-muted">
                            {t("admin.detail.departmentReviewNoItems")}
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {departmentReviews.map((review) => {
                              const statusLabel =
                                review.status === "REQUESTED"
                                  ? review.sentAt
                                    ? t("admin.detail.departmentReviewWaitingResponse")
                                    : t("admin.detail.departmentReviewNotSent")
                                  : review.status === "IN_REVIEW"
                                    ? t("admin.detail.departmentReviewWaitingResponse")
                                    : review.status === "INFO_REQUESTED"
                                      ? t("admin.departmentReviews.statuses.INFO_REQUESTED")
                                      : review.status === "COMPLETED"
                                        ? t("admin.detail.departmentReviewResponseReceived")
                                        : t("admin.departmentReviews.statuses.CANCELLED");
                              const statusTone =
                                review.status === "COMPLETED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : review.status === "INFO_REQUESTED"
                                    ? "bg-amber-100 text-amber-800"
                                    : review.status === "IN_REVIEW"
                                      ? "bg-sky-100 text-sky-800"
                                      : "bg-slate-100 text-slate-700";
                              const remaining = getSlaDurationParts(
                                review.remainingSlaSeconds
                              );
                              const remainingLabel = remaining
                                ? t("admin.detail.departmentReviewRemaining")
                                    .replace("{days}", String(remaining.days))
                                    .replace("{hours}", String(remaining.hours))
                                    .replace("{minutes}", String(remaining.minutes))
                                : t("admin.departmentReviews.slaUnknown");
                              const progressPercent =
                                review.remainingSlaSeconds === null
                                  ? null
                                  : Math.min(
                                      100,
                                      Math.max(
                                        0,
                                        Math.round(
                                          (1 -
                                            Math.max(
                                              0,
                                              review.remainingSlaSeconds
                                            ) /
                                              ((review.slaBusinessDays ?? 3) *
                                                24 *
                                                60 *
                                                60)) *
                                            100
                                        )
                                      )
                                    );
                              return (
                                <article
                                  key={review.id}
                                  className="rounded-xl border border-slate-200 bg-white p-4"
                                >
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                      <h5 className="text-sm font-semibold text-slate-900">
                                        {review.departmentName}
                                      </h5>
                                      <p className="mt-1 text-xs text-slate-500">
                                        {review.status === "COMPLETED"
                                          ? t("admin.detail.departmentReviewRespondedAt")
                                          : review.sentAt
                                            ? t("admin.detail.departmentReviewSentAt")
                                            : t("admin.detail.departmentReviewCreatedAt")}
                                        :{" "}
                                        {formatDate(
                                          review.respondedAt ??
                                            review.sentAt ??
                                            review.requestedAt
                                        )}
                                      </p>
                                    </div>
                                    <span
                                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone}`}
                                    >
                                      {statusLabel}
                                    </span>
                                  </div>
                                  <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                      <dt className="font-semibold text-slate-500">
                                        {t("admin.detail.departmentReviewReceivedAt")}
                                      </dt>
                                      <dd className="mt-1 text-slate-800">
                                        {review.receivedAt
                                          ? formatDate(review.receivedAt)
                                          : "—"}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="font-semibold text-slate-500">
                                        {t("admin.departmentReviews.due")}
                                      </dt>
                                      <dd className="mt-1 text-slate-800">
                                        {review.dueAt ? formatDate(review.dueAt) : "—"}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="font-semibold text-slate-500">
                                        {t("admin.departmentReviews.remaining")}
                                      </dt>
                                      <dd className="mt-1 text-slate-800">
                                        {review.status === "INFO_REQUESTED"
                                          ? t("admin.detail.departmentReviewPaused")
                                              .replace("{time}", remainingLabel)
                                          : review.status === "IN_REVIEW"
                                            ? remainingLabel
                                            : "—"}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="font-semibold text-slate-500">
                                        {t("admin.detail.departmentReviewRecommendation")}
                                      </dt>
                                      <dd className="mt-1 text-slate-800">
                                        {review.responseStatus
                                          ? t(
                                              `admin.departmentReviews.responses.${review.responseStatus}` as never
                                            )
                                          : "—"}
                                      </dd>
                                    </div>
                                  </dl>
                                  {(review.status === "IN_REVIEW" ||
                                    review.status === "INFO_REQUESTED") && (
                                    <div
                                      className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"
                                      role="progressbar"
                                      aria-label={t(
                                        "admin.departmentReviews.slaProgressTitle"
                                      )}
                                      aria-valuemin={0}
                                      aria-valuemax={100}
                                      aria-valuenow={progressPercent ?? 0}
                                    >
                                      <div
                                        className={`h-full rounded-full ${
                                          review.status === "INFO_REQUESTED"
                                            ? "bg-amber-500"
                                            : progressPercent === 100
                                              ? "bg-rose-500"
                                              : "bg-emerald-500"
                                        }`}
                                        style={{
                                          width: `${progressPercent ?? 0}%`,
                                        }}
                                      />
                                    </div>
                                  )}
                                  {review.responseNotes && (
                                    <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                                      <span className="font-semibold">
                                        {t("admin.departmentReviews.response")}:
                                      </span>{" "}
                                      {review.responseNotes}
                                    </p>
                                  )}
                                  {review.status === "COMPLETED" && (
                                    <>
                                      {review.scoreBand && (
                                        <div className="mt-3">
                                          <span
                                            className={cn(
                                              "rounded-full px-2.5 py-1 text-xs font-semibold",
                                              review.scoreBand === "POSITIVE"
                                                ? "bg-emerald-100 text-emerald-700"
                                                : review.scoreBand === "NEUTRAL"
                                                  ? "bg-amber-100 text-amber-800"
                                                  : "bg-rose-100 text-rose-700"
                                            )}
                                          >
                                            {t(
                                              `admin.departmentReviews.bands.${review.scoreBand}` as never
                                            )}
                                            {review.scoreAverage !== null
                                              ? ` · ${review.scoreAverage}/5`
                                              : ""}
                                          </span>
                                        </div>
                                      )}
                                      {review.scores && (
                                        <ul className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
                                          {criteriaForDepartment(review.department).map(
                                            (criterion) => {
                                              const value =
                                                review.scores?.[criterion.id];
                                              if (typeof value !== "number") {
                                                return null;
                                              }
                                              return (
                                                <li
                                                  key={criterion.id}
                                                  className="flex justify-between gap-2 rounded-md bg-slate-50 px-3 py-2"
                                                >
                                                  <span>
                                                    {lang === "en"
                                                      ? criterion.en
                                                      : criterion.es}
                                                  </span>
                                                  <span className="font-semibold tabular-nums">
                                                    {value}/5
                                                  </span>
                                                </li>
                                              );
                                            }
                                          )}
                                        </ul>
                                      )}
                                    </>
                                  )}
                                  <Link
                                    href={`/admin/reviews/${review.id}`}
                                    className="mt-3 inline-flex text-xs font-semibold text-navy-800 underline underline-offset-2"
                                  >
                                    {t("admin.detail.openDepartmentReview")}
                                  </Link>
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}
                    {approvalExceptions.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs font-semibold text-amber-900">
                          {t("admin.detail.approvalExceptionHistory")}
                        </p>
                        {approvalExceptions.map((exception) => (
                          <div key={exception.id} className="mt-2 text-xs text-amber-900">
                            <p>
                              {exception.created_at
                                ? formatDate(exception.created_at)
                                : "—"}{" "}
                              · {exception.actor_email ?? "—"}
                            </p>
                            <p className="mt-1">{exception.reason}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Accordion>

                <Accordion title={t("admin.detail.specializedValidation")} className="order-4">
                  <SpecializedHistory
                    entries={specializedHistory}
                    unavailable={specializedHistoryUnavailable}
                  />
                </Accordion>

                <Accordion title={t("admin.detail.dueDiligenceVerification")} className="order-2">
                  {!dueDiligenceComplete && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-[12px] leading-relaxed text-amber-900">
                      <p className="font-semibold">
                        {t("admin.detail.dueDiligenceBeforeScoringTitle")}
                      </p>
                      <p className="mt-1">
                        {t("admin.detail.dueDiligenceRequired").replace(
                          "{missing}",
                          String(missingChecks.length)
                        )}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12.5px] font-semibold text-ink">
                      {t("admin.detail.verificationsTitle")}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {CHECK_RESULTS.filter((r) => (resultCounts[r] ?? 0) > 0).map((r) => (
                        <span
                          key={r}
                          className="inline-flex items-center gap-1.5 rounded-full border border-navy-800/10 bg-white px-2 py-0.5 text-[11px] font-medium text-ink"
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT[CHECK_RESULT_TONES[r] ?? "gray"])} />
                          <span className="tabular-nums">{resultCounts[r]}</span>
                          <span>·</span>
                          <span>{t(`admin.detail.checkResults.${checkResultKey(r)}` as never)}</span>
                        </span>
                      ))}
                      {CHECK_RESULTS.every((r) => (resultCounts[r] ?? 0) === 0) && (
                        <span className="text-[11px] text-ink-muted">{t("admin.detail.resultsSummary")}: —</span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 space-y-2.5">
                    {REQUIRED_DUE_DILIGENCE_CHECK_IDS.map((cid, idx) => {
                      const row = evaluation.section12.checks.find((c) => c.id === cid);
                      const result = row?.result ?? "";
                      const tone = CHECK_RESULT_TONES[result] ?? "gray";
                      const card = result ? CHECK_CARD_STYLES[tone] : UNEVALUATED_CARD;
                      const statusLabel = result
                        ? t(`admin.detail.checkResults.${checkResultKey(result)}` as never)
                        : t("admin.detail.checkNotEvaluated");
                      return (
                        <div key={cid} className={cn("rounded-xl border p-3.5 transition-colors", card.wrap)}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={cn(
                                  "grid h-7 w-7 shrink-0 place-items-center rounded-lg font-mono text-[11px] font-bold",
                                  card.chip
                                )}
                              >
                                {String(idx + 1).padStart(2, "0")}
                              </span>
                              <span
                                className="min-w-0 truncate text-[13px] font-semibold text-ink"
                                title={t(`admin.detail.checkTable.${cid}` as never)}
                              >
                                {t(`admin.detail.checkTable.${cid}` as never)}
                              </span>
                            </div>
                            <Badge tone={tone}>{statusLabel}</Badge>
                          </div>
                          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                            <div>
                              <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                                {t("admin.detail.resultLabel")}
                              </span>
                              <Select
                                className="h-9 w-full text-[12.5px]"
                                value={result}
                                onChange={(e) =>
                                  patchEval((ev) => ({
                                    ...ev,
                                    section12: {
                                      ...ev.section12,
                                      checks: ev.section12.checks.map((c) =>
                                        c.id === cid ? { ...c, result: e.target.value } : c
                                      ),
                                    },
                                  }))
                                }
                              >
                                <option value="">{t("admin.detail.checkNotEvaluated")}</option>
                                {CHECK_RESULTS.map((cr) => (
                                  <option key={cr} value={cr}>
                                    {t(`admin.detail.checkResults.${checkResultKey(cr)}` as never)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                            <div>
                              <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                                {t("admin.detail.dateLabel")}
                              </span>
                              <Input
                                type="date"
                                className="h-9 w-full text-[12.5px]"
                                value={row?.date ?? ""}
                                onChange={(e) =>
                                  patchEval((ev) => ({
                                    ...ev,
                                    section12: {
                                      ...ev.section12,
                                      checks: ev.section12.checks.map((c) =>
                                        c.id === cid ? { ...c, date: e.target.value } : c
                                      ),
                                    },
                                  }))
                                }
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                                {t("admin.detail.notes")}
                              </span>
                              <Input
                                className="h-9 w-full text-[12.5px]"
                                value={row?.notes ?? ""}
                                placeholder={t("admin.detail.notes")}
                                onChange={(e) =>
                                  patchEval((ev) => ({
                                    ...ev,
                                    section12: {
                                      ...ev.section12,
                                      checks: ev.section12.checks.map((c) =>
                                        c.id === cid ? { ...c, notes: e.target.value } : c
                                      ),
                                    },
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Accordion>
                </div>
              </div>

              <div className="border-t border-navy-800/10 pt-6">
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-navy-800 font-mono text-[11px] font-bold text-white">
                    2
                  </span>
                  <h3 className="font-display text-[14px] font-semibold text-navy-900">
                    {t("admin.detail.section13")}
                  </h3>
                </div>

                <div className="mt-4">
                <Accordion title={t("admin.detail.decisionFollowUp")} defaultOpen={true}>
                <div>
                <p className="mb-2 mt-4 text-[13px] font-medium text-ink">{t("admin.detail.decision")}</p>
                <div className="flex flex-wrap gap-2">
                  {DECISION_OPTIONS.map((st) => {
                    const active = evaluation.section13.decision === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          patchEval((ev) => ({ ...ev, section13: { ...ev.section13, decision: st } }))
                        }
                        className={cn(
                          "rounded-xl border px-3 py-2 text-[12px] font-semibold transition-colors",
                          active ? ACTIVE_BUTTON_TONES[statusTone(st)] : INACTIVE_BUTTON
                        )}
                      >
                        {t(`admin.detail.decisions.${st}` as never)}
                      </button>
                    );
                  })}
                </div>

                {pendingFinalApproval && (
                  <div className="mt-4 rounded-xl border border-gold-300 bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-semibold">
                      {t("admin.detail.pendingFinalApprovalTitle")}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed">
                      {canConfirmRegistration
                        ? t("admin.detail.pendingFinalApprovalManagerHint")
                        : t("admin.detail.pendingFinalApprovalWaitHint")}
                    </p>
                  </div>
                )}

                {hasPendingApprovalReviews && (
                  <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-semibold">
                      {t("admin.detail.departmentReviewsPending")}
                    </p>
                    {departmentReviewLoadError ? (
                      <p className="mt-2 text-xs">
                        {t("admin.detail.departmentReviewStatusUnavailable")}
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-xs">
                        {pendingDepartmentReviews.map((review) => (
                          <li
                            key={review.id}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>
                              {review.departmentName} ·{" "}
                              {review.status === "REQUESTED"
                                ? review.sentAt
                                  ? t(
                                      "admin.detail.departmentReviewWaitingResponse"
                                    )
                                  : t("admin.detail.departmentReviewNotSent")
                                : review.status === "INFO_REQUESTED"
                                  ? t(
                                      "admin.departmentReviews.statuses.INFO_REQUESTED"
                                    )
                                  : review.status === "CANCELLED"
                                    ? t(
                                        "admin.departmentReviews.statuses.CANCELLED"
                                      )
                                    : t(
                                        "admin.detail.departmentReviewWaitingResponse"
                                      )}
                            </span>
                            <Link
                              className="font-semibold underline underline-offset-2"
                              href={`/admin/reviews/${review.id}`}
                            >
                              {t("admin.detail.openDepartmentReview")}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    {canApproveException(role) && !departmentReviewLoadError && (
                      <Field
                        className="mt-3"
                        label={t("admin.detail.approvalExceptionReason")}
                      >
                        <Textarea
                          rows={3}
                          minLength={10}
                          maxLength={1000}
                          required
                          value={approvalExceptionReason}
                          onChange={(event) =>
                            setApprovalExceptionReason(event.target.value)
                          }
                        />
                      </Field>
                    )}
                  </div>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Field label={t("admin.detail.conditions")} className="sm:col-span-2">
                    <Textarea
                      rows={3}
                      value={evaluation.section13.conditions}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section13: { ...ev.section13, conditions: e.target.value } }))}
                    />
                  </Field>
                  <Field label={t("admin.detail.purchaseLimits")}>
                    <Input
                      value={evaluation.section13.purchaseLimits}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section13: { ...ev.section13, purchaseLimits: e.target.value } }))}
                    />
                  </Field>
                  <Field label={t("admin.detail.nextRenewal")}>
                    <Input
                      type="date"
                      value={evaluation.section13.nextRenewal}
                      onChange={(e) => patchEval((ev) => ({ ...ev, section13: { ...ev.section13, nextRenewal: e.target.value } }))}
                    />
                  </Field>
                </div>

                </div>

                <div className="mt-5">
                  <p className="mb-2 text-[13px] font-medium text-ink">{t("admin.detail.reviewersTitle")}</p>
                  <div className="space-y-2">
                    {evaluation.section13.signatures.map((sig, i) => (
                      <div key={i} className="rounded-xl border border-navy-800/10 bg-bone-50/40 px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            className="h-10 flex-1 min-w-[160px] text-[12.5px]"
                            value={sig.role}
                            onChange={(e) =>
                              patchEval((ev) => ({
                                ...ev,
                                section13: {
                                  ...ev.section13,
                                  signatures: ev.section13.signatures.map((s, j) => (j === i ? { ...s, role: e.target.value } : s)),
                                },
                              }))
                            }
                          >
                            <option value="ANALISTA">{t("admin.detail.reviewerRoles.ANALISTA" as never)}</option>
                            <option value="GERENCIA">{t("admin.detail.reviewerRoles.GERENCIA" as never)}</option>
                            <option value="FINANZAS">{t("admin.detail.reviewerRoles.FINANZAS" as never)}</option>
                            <option value="CUMPLIMIENTO">{t("admin.detail.reviewerRoles.CUMPLIMIENTO" as never)}</option>
                          </Select>
                          <Input
                            className="h-10 flex-1 min-w-[140px] text-[12.5px]"
                            value={sig.name}
                            placeholder="Nombre"
                            onChange={(e) =>
                              patchEval((ev) => ({
                                ...ev,
                                section13: {
                                  ...ev.section13,
                                  signatures: ev.section13.signatures.map((s, j) => (j === i ? { ...s, name: e.target.value } : s)),
                                },
                              }))
                            }
                          />
                          <Input
                            type="date"
                            className="h-10 w-40 text-[12.5px]"
                            value={sig.date ?? ""}
                            onChange={(e) =>
                              patchEval((ev) => ({
                                ...ev,
                                section13: {
                                  ...ev.section13,
                                  signatures: ev.section13.signatures.map((s, j) => (j === i ? { ...s, date: e.target.value } : s)),
                                },
                              }))
                            }
                          />
                          <button
                            onClick={() =>
                              patchEval((ev) => ({
                                ...ev,
                                section13: {
                                  ...ev.section13,
                                  signatures: ev.section13.signatures.filter((_, j) => j !== i),
                                },
                              }))
                            }
                            className="ml-1 text-[12px] text-ink-muted hover:text-danger"
                          >
                            {t("common.remove")}
                          </button>
                        </div>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        patchEval((ev) => ({
                          ...ev,
                          section13: {
                            ...ev.section13,
                            signatures: [...ev.section13.signatures, { role: "ANALISTA", name: "", date: "" }],
                          },
                        }))
                      }
                    >
                      + {t("common.add")}
                    </Button>
                  </div>
                </div>
                </Accordion>
                </div>

                <div className="mt-6 flex items-center justify-between gap-3 border-t border-navy-800/10 pt-4">
                  <p className="text-[11.5px] text-ink-muted">
                    {decisionBlocked
                      ? decisionBlockHint
                      : approvalDecision
                        ? awaitingFinalApproval
                          ? t("admin.detail.finalApprovalRequiredHint")
                          : t("admin.detail.confirmAndSyncAdm")
                        : t("admin.detail.confirmRejection")}
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => void saveEvaluation()}
                    disabled={saving === "eval" || decisionBlocked}
                  >
                    {saving === "eval"
                      ? t("common.saving")
                      : approvalDecision
                        ? awaitingFinalApproval
                          ? t("admin.detail.sendForFinalApproval")
                          : pendingFinalApproval
                            ? t("admin.detail.confirmFinalApproval")
                            : t("admin.detail.confirmAndSyncAdm")
                        : evaluation.section13.decision === "RECHAZADO"
                          ? t("admin.detail.confirmRejection")
                          : t("admin.detail.confirmDecision")}
                  </Button>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-navy-800/10 bg-white p-5">
            <h2 className="font-display text-[15px] font-semibold text-navy-900">
              {t("admin.detail.requestChanges")}
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-muted">
              {t("admin.detail.requestChangesNote")}
            </p>

            {showReq ? (
              <div className="mt-3 space-y-3">
                {pendingDocs.length > 0 && (
                  <div className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-[12px] text-ink">
                    <span className="font-semibold text-warning">
                      {t("admin.detail.pendingDocsTitle")}
                    </span>
                    <ul className="mt-1 list-inside list-disc text-ink-muted">
                      {pendingDocs.map((ref) => {
                        const label =
                          dict.s9.docDescriptions[ref as keyof typeof dict.s9.docDescriptions] ??
                          ref;
                        return <li key={ref}>{label}</li>;
                      })}
                    </ul>
                  </div>
                )}
                <div>
                  <span className="mb-1 block text-[12px] font-semibold text-ink">
                    {t("admin.detail.requestNoteLabel")}
                  </span>
                  <Textarea
                    rows={4}
                    minLength={10}
                    maxLength={2000}
                    required
                    value={reqNote}
                    onChange={(e) => setReqNote(e.target.value)}
                    placeholder={t("admin.detail.requestNoteHint")}
                    className="text-[13px]"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">
                    {t("admin.detail.requestNoteRequiredHint")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => void requestChanges()}
                    disabled={reqLoading || reqNote.trim().length < 10}
                  >
                    {reqLoading ? t("common.loading") : t("admin.detail.requestSend")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setShowReq(false);
                      setReqNote("");
                    }}
                    disabled={reqLoading}
                  >
                    {t("admin.detail.requestCancel")}
                  </Button>
                </div>
              </div>
            ) : (
              !reqLink && (
                <Button
                  type="button"
                  variant="danger"
                  className="mt-3"
                  onClick={() => setShowReq(true)}
                  disabled={reqLoading}
                >
                  {reqLoading ? t("common.loading") : t("admin.detail.requestChanges")}
                </Button>
              )
            )}

            {reqLink && (
              <div className="mt-3 rounded-xl border border-navy-800/10 bg-bone-100 px-4 py-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                  {t("admin.detail.changedLinkTitle")}
                </p>
                <a
                  href={reqLink}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-0.5 block break-all text-[13px] text-navy-700 underline underline-offset-2"
                >
                  {reqLink}
                </a>
                {reqMail === "failed" && (
                  <p className="mt-1.5 text-[11.5px] font-medium text-rose-600">
                    {t("admin.detail.requestMailFailed")}
                  </p>
                )}
                {reqMail === "skipped" && reqMail !== null && (
                  <p className="mt-1.5 text-[11.5px] font-medium text-amber-700">
                    {t("admin.detail.requestMailSkipped")}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={modal !== null}
        onClose={() => setModal(null)}
        title={modal ? sectionTitle(modal, dict) : ""}
        maxWidth="max-w-4xl"
      >
        {modal && (
          <SectionBody
            section={modal}
            data={data}
            regId={reg.id}
            signatureDoc={signatureDoc}
          />
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
function fileExt(name?: string | null): string {
  if (!name) return "?";
  const i = name.lastIndexOf(".");
  if (i < 0 || i === name.length - 1) return "?";
  return name.slice(i + 1).slice(0, 5);
}

function FieldValue({ label, value }: { label: string; value: string }) {
  return value ? (
    <div className="min-w-0">
      <p className="truncate text-[12px] uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-0.5 text-[13.5px] text-ink">{value}</p>
    </div>
  ) : null;
}

type Dict = ReturnType<typeof useDict>;

function sectionTitle(key: SectionKey, d: Dict): string {
  const titles: Record<SectionKey, string> = {
    s1: d.s1.title,
    s2: d.s2.title,
    s3: d.s3.title,
    s4: d.s4.title,
    s5: d.s5.title,
    s6: d.s6.title,
    s7: d.s7.title,
    s8: d.s8.title,
    s9: d.s9.title,
    s10: d.s10.title,
    s11: d.s11.title,
  };
  return titles[key];
}

function MiniRow({ label, value }: { label?: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      {label ? (
        <span className="truncate text-[12px] text-ink-muted">{label}</span>
      ) : null}
      <span
        className={cn(
          "break-words text-[12.5px] font-medium text-ink",
          label ? "max-w-[62%] text-right" : "w-full text-left"
        )}
      >
        {value || "—"}
      </span>
    </div>
  );
}

function SummaryCard({
  title,
  rows,
  onOpen,
}: {
  title: string;
  rows: Array<{ label?: string; value: string }>;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-navy-800/10 bg-white p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-navy-800/25 hover:shadow-md"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-[14px] font-semibold tracking-tight text-navy-900">
          {title}
        </h3>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-ink-muted transition-colors group-hover:text-navy-700">
          {t("admin.detail.viewDetails")}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
            aria-hidden
          >
            <path d="M5 12h14" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        </span>
      </div>
      <div className="mt-3 space-y-1.5">
        {rows.length === 0 ? (
          <p className="text-[12.5px] text-ink-muted">—</p>
        ) : (
          rows.map((r, i) => <MiniRow key={i} label={r.label} value={r.value} />)
        )}
      </div>
    </button>
  );
}

function Accordion({
  title,
  children,
  defaultOpen = false,
  className,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border bg-white shadow-xs transition-colors",
        open
          ? "border-navy-800/20 shadow-sm ring-1 ring-navy-800/5"
          : "border-navy-800/10 hover:border-navy-800/20",
        className
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "group flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-navy-700 sm:px-5",
          open ? "bg-navy-50/70" : "bg-white hover:bg-bone-50/80"
        )}
        aria-expanded={open}
      >
        <h4 className="text-[14px] font-semibold leading-snug text-slate-900">{title}</h4>
        <span
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors",
            open
              ? "border-navy-800/15 bg-white text-navy-800"
              : "border-slate-200 bg-slate-50 text-slate-500 group-hover:border-navy-800/15 group-hover:text-navy-800"
          )}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cn("h-4 w-4 transition-transform", open ? "rotate-180" : "")}
            aria-hidden
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-navy-800/10 bg-bone-50/30 px-4 py-5 sm:px-5">
          {children}
        </div>
      )}
    </div>
  );
}

function SectionCards({
  data,
  docs,
  pendingDocs,
  onOpen,
}: {
  data: SupplierData;
  docs: DocumentRow[];
  pendingDocs: string[];
  onOpen: (k: SectionKey) => void;
}) {
  const { t, lang } = useI18n();
  const d = useDict();
  const s1 = data.section1;
  const yn = (v: string) => (v === "si" ? t("common.yes") : v === "no" ? t("common.no") : "—");
  const mapOr = (v: string, m?: Record<string, string>) =>
    m && m[v] ? m[v] : v || "—";

  const yesCount = data.section8.compliance.filter((c) => c.answer === "si").length;

  const cards: Array<{
    key: SectionKey;
    title: string;
    rows: Array<{ label?: string; value: string }>;
  }> = [
    {
      key: "s1",
      title: d.s1.title,
      rows: [
        { label: d.s1.taxId, value: s1.taxId },
        {
          label: d.s1.nationality,
          value: s1.nationality ? countryName(s1.nationality, lang) : "",
        },
        { label: d.s1.provinceCountry, value: s1.provinceCountry },
        { label: d.s1.mainEconomicActivity, value: s1.mainEconomicActivity },
      ],
    },
    {
      key: "s2",
      title: d.s2.title,
      rows: data.section2.contacts.slice(0, 2).map((c) => ({
        label: mapOr(c.role, (d as never as { s2: { roles: Record<string, string> } }).s2.roles),
        value: [c.name, c.position].filter(Boolean).join(" · "),
      })),
    },
    {
      key: "s3",
      title: d.s3.title,
      rows: [
        { label: d.s3.legalRepName, value: data.section3.legalRepName },
        { label: d.s3.pep, value: yn(data.section3.pep) },
        { label: d.s3.relatedToSbc, value: yn(data.section3.relatedToSbc) },
      ],
    },
    {
      key: "s4",
      title: d.s4.title,
      rows: [
        {
          label: d.s4.taxCondition,
          value: mapOr(data.section4.taxCondition, d.s4.taxConditions),
        },
        {
          label: d.s4.tss,
          value: data.section4.tss.map((k) => mapOr(k, d.s4.tssOptions)).join(" · "),
        },
        {
          label: d.s4.specialRegime,
          value: data.section4.specialRegime
            .map((k) => mapOr(k, d.s4.specialRegimeOptions))
            .join(" · "),
        },
      ],
    },
    {
      key: "s5",
      title: d.s5.title,
      rows: [
        { label: d.s5.bank, value: data.section5.bank },
        { label: d.s5.accountHolder, value: data.section5.accountHolder },
        { label: d.s5.currency, value: mapOr(data.section5.currency, d.s5.currencies) },
        { label: d.s5.offersCredit, value: yn(data.section5.offersCredit) },
      ],
    },
    {
      key: "s6",
      title: d.s6.title,
      rows: [
        { label: d.s6.yearsExperience, value: data.section6.yearsExperience },
        {
          label: d.s6.coverage,
          value: data.section6.coverage.map((k) => mapOr(k, d.s6.coverageOptions)).join(" · "),
        },
      ],
    },
    {
      key: "s7",
      title: d.s7.title,
      rows: data.section7.references.slice(0, 2).map((r) => ({
        label: r.client || d.s7.client,
        value: [r.contact, r.phoneEmail].filter(Boolean).join(" · "),
      })),
    },
    {
      key: "s8",
      title: d.s8.title,
      rows: [
        {
          label: t("admin.detail.resultsSummary"),
          value: `${yesCount} / ${data.section8.compliance.length}`,
        },
      ],
    },
    {
      key: "s9",
      title: d.s9.title,
      rows: [
        { label: t("admin.detail.documents"), value: String(docs.length) },
        { label: t("docs.pending"), value: String(pendingDocs.length) },
      ],
    },
    {
      key: "s10",
      title: d.s10.title,
      rows: data.section10.authorizations
        .slice(0, 3)
        .map((a) => ({ value: d.s10.authorizations[Number(a)] ?? a })),
    },
    {
      key: "s11",
      title: d.s11.title,
      rows: [
        { label: d.s11.signerName, value: data.section11.signerName },
        { label: d.s11.signDate, value: data.section11.signedDate },
      ],
    },
  ];

  return (
    <div>
      <h2 className="mb-3 font-display text-[15px] font-semibold text-navy-900">
        {t("admin.detail.sectionsTitle")}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <SummaryCard
            key={c.key}
            title={c.title}
            rows={c.rows}
            onOpen={() => onOpen(c.key)}
          />
        ))}
      </div>
    </div>
  );
}

function SectionBody({
  section,
  data,
  regId,
  signatureDoc,
}: {
  section: SectionKey;
  data: SupplierData;
  regId: string;
  signatureDoc?: DocumentRow;
}) {
  const { t, lang } = useI18n();
  const d = useDict();
  const s1 = data.section1;
  const s3 = data.section3;
  const s4 = data.section4;
  const s5 = data.section5;
  const s6 = data.section6;

  const yn = (v: string) => (v === "si" ? t("common.yes") : v === "no" ? t("common.no") : "—");
  const mapOr = (v: string, m?: Record<string, string>) =>
    m && m[v] ? m[v] : v || "—";
  const show = (k: SectionKey) => section === k;

  return (
    <div>
      {show("s1") && (
        <>
      <h2 className="font-display text-[15px] font-semibold text-navy-900">
        {d.s1.title}
      </h2>
      <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
        <FieldValue label={d.s1.providerType} value={mapOr(s1.providerType, (d as never as { s1: { pTypes: Record<string, string> } }).s1.pTypes)} />
        <FieldValue label={d.s1.legalName} value={s1.legalName} />
        <FieldValue label={d.s1.commercialName} value={s1.commercialName} />
        <FieldValue label={d.s1.taxId} value={s1.taxId} />
        <FieldValue
          label={d.s1.nationality}
          value={s1.nationality ? countryName(s1.nationality, lang) : ""}
        />
        <FieldValue label={d.s1.registryNo} value={s1.registryNo} />
        <FieldValue label={d.s1.registryExpiry} value={s1.registryExpiry} />
        <FieldValue label={d.s1.exporterCodeExpiry} value={s1.exporterCodeExpiry} />
        <FieldValue label={d.s1.foundedDate} value={s1.foundedDate} />
        <FieldValue label={d.s1.legalAddress} value={s1.legalAddress} />
        <FieldValue label={d.s1.provinceCountry} value={s1.provinceCountry} />
        <FieldValue label={d.s1.phoneEmail} value={s1.phoneEmail} />
        <FieldValue label={d.s1.website} value={s1.website} />
        <FieldValue label={d.s1.mainEconomicActivity} value={s1.mainEconomicActivity} />
        <FieldValue label={d.s1.goodsServices} value={s1.goodsServices} />
      </div>
        </>
      )}

      {show("s2") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s2.title}
      </h3>
      <div className="mt-3 space-y-2.5">
        {data.section2.contacts.length === 0 && <p className="text-[13px] text-ink-muted">—</p>}
        {data.section2.contacts.map((c, i) => (
          <div key={i} className="rounded-xl border border-navy-800/10 px-4 py-3">
            <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
              <FieldValue label={d.s2.role} value={mapOr(c.role, (d as never as { s2: { roles: Record<string, string> } }).s2.roles)} />
              <FieldValue label={d.s2.name} value={c.name} />
              <FieldValue label={d.s2.position} value={c.position} />
              <FieldValue label={d.s2.phone} value={c.phone} />
              <FieldValue label={d.s2.email} value={c.email} />
            </div>
          </div>
        ))}
      </div>
        </>
      )}

      {show("s3") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s3.title}
      </h3>
      <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
        <FieldValue label={d.s3.legalRepName} value={s3.legalRepName} />
        <FieldValue label={d.s3.legalRepId} value={s3.legalRepId} />
        <FieldValue label={d.s3.shareholders} value={s3.shareholders} />
        <FieldValue label={d.s3.pep} value={yn(s3.pep)} />
        <FieldValue label={d.s3.pepDetail} value={s3.pepDetail} />
        <FieldValue label={d.s3.relatedToSbc} value={yn(s3.relatedToSbc)} />
        <FieldValue label={d.s3.relatedToSbcDetail} value={s3.relatedToSbcDetail} />
        <FieldValue label={d.s3.relatedCompanies} value={s3.relatedCompanies} />
      </div>
        </>
      )}

      {show("s4") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s4.title}
      </h3>
      <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
        <FieldValue
          label={d.s4.taxReceipts}
          value={s4.taxReceipts
            .map((k) => (k === "ncf" ? d.s4.t1 : k === "ecf" ? d.s4.t2 : k === "na" ? d.s4.t3 : k))
            .join(" · ")}
        />
        <FieldValue label={d.s4.taxCondition} value={mapOr(s4.taxCondition, d.s4.taxConditions)} />
        <FieldValue label={d.s4.tss} value={s4.tss.map((k) => mapOr(k, d.s4.tssOptions)).join(" · ")} />
        <FieldValue label={d.s4.withholdings} value={s4.withholdings} />
        <FieldValue label={d.s4.specialRegime} value={s4.specialRegime.map((k) => mapOr(k, d.s4.specialRegimeOptions)).join(" · ")} />
        <FieldValue label={d.s4.specialRegimeOther} value={s4.specialRegimeOther} />
      </div>
        </>
      )}

      {show("s5") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s5.title}
      </h3>
      <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
        <FieldValue label={d.s5.bank} value={s5.bank} />
        <FieldValue label={d.s5.accountHolder} value={s5.accountHolder} />
        <FieldValue label={d.s5.accountHolderId} value={s5.accountHolderId} />
        <FieldValue label={d.s5.accountType} value={s5.accountType.map((k) => mapOr(k, d.s5.accountTypes)).join(" · ")} />
        <FieldValue label={d.s5.currency} value={mapOr(s5.currency, d.s5.currencies)} />
        <FieldValue label={d.s5.currencyOther} value={s5.currencyOther} />
        <FieldValue label={d.s5.accountNumber} value={s5.accountNumber} />
        <FieldValue label={d.s5.swift} value={s5.swift} />
        <FieldValue label={d.s5.paymentTerms} value={s5.paymentTerms.map((k) => mapOr(k, d.s5.paymentTermsOptions)).join(" · ")} />
        <FieldValue label={d.s5.creditDays} value={s5.creditDays} />
        <FieldValue label={d.s5.advancePct} value={s5.advancePct} />
        <FieldValue label={d.s5.offersCredit} value={yn(s5.offersCredit)} />
        <FieldValue label={d.s5.creditCompanies} value={(s5.creditCompanies ?? []).join(" · ")} />
      </div>
        </>
      )}

      {show("s6") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s6.title}
      </h3>
      <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
        <FieldValue label={d.s6.yearsExperience} value={s6.yearsExperience} />
        <FieldValue label={d.s6.coverage} value={s6.coverage.map((k) => mapOr(k, d.s6.coverageOptions)).join(" · ")} />
        <FieldValue label={d.s6.coverageDetail} value={s6.coverageDetail} />
        <FieldValue label={d.s6.supplyCapacity} value={mapOr(s6.supplyCapacity, d.s6.supplyCapacityOptions)} />
        <FieldValue label={d.s6.avgDeliveryTime} value={mapOr(s6.avgDeliveryTime, d.s6.avgDeliveryTimeOptions)} />
        <FieldValue label={d.s6.warrantyPolicy} value={s6.warrantyPolicy} />
        <FieldValue label={d.s6.brands} value={s6.brands} />
      </div>
        </>
      )}

      {show("s7") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s7.title}
      </h3>
      <div className="mt-3 space-y-2.5">
        {data.section7.references.length === 0 && <p className="text-[13px] text-ink-muted">—</p>}
        {data.section7.references.map((r, i) => (
          <div key={i} className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-xl border border-navy-800/10 px-4 py-3 sm:grid-cols-2">
            <FieldValue label={d.s7.client} value={r.client} />
            <FieldValue label={d.s7.contact} value={r.contact} />
            <FieldValue label={d.s7.phoneEmail} value={r.phoneEmail} />
            <FieldValue label={d.s7.product} value={r.product} />
          </div>
        ))}
      </div>
        </>
      )}

      {show("s8") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s8.title}
      </h3>
      <div className="mt-3 space-y-2">
        {data.section8.compliance.map((c, i) => (
          <div key={c.id} className="rounded-xl border border-navy-800/10 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[13px] leading-relaxed text-ink">{d.s8.questions[i] ?? c.id}</p>
              <Badge tone={c.answer === "si" ? "amber" : c.answer === "no" ? "green" : "gray"}>
                {yn(c.answer)}
              </Badge>
            </div>
            {c.explanation && (
              <p className="mt-1.5 text-[12.5px] text-ink-muted">{c.explanation}</p>
            )}
          </div>
        ))}
      </div>
        </>
      )}

      {show("s9") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s9.title}
      </h3>
      <div className="mt-3 space-y-1.5">
        {data.section9.documents.filter((x) => x.checked).map((doc) => (
          <div key={doc.ref} className="flex items-start gap-3 rounded-xl border border-navy-800/10 px-4 py-2.5">
            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-navy-800 text-[10.5px] font-bold text-white">
              {doc.ref}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-snug text-ink">
                {d.s9.docDescriptions[doc.ref as keyof typeof d.s9.docDescriptions] ?? doc.ref}
              </p>
              {doc.note && <p className="text-[12px] text-ink-muted">{doc.note}</p>}
            </div>
          </div>
        ))}
        {data.section9.documents.filter((x) => x.checked).length === 0 && (
          <p className="text-[13px] text-ink-muted">—</p>
        )}
      </div>
        </>
      )}

      {show("s10") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s10.title}
      </h3>
      <div className="mt-3 space-y-2">
        {data.section10.authorizations.length === 0 && (
          <p className="text-[13px] text-ink-muted">—</p>
        )}
        {data.section10.authorizations.map((a, i) => (
          <div key={i} className="flex items-start gap-2.5 rounded-xl border border-navy-800/10 px-4 py-2.5 text-[13px] text-ink">
            <span className="mt-0.5 text-success">✓</span>
            <span className="leading-relaxed">{d.s10.authorizations[Number(a)] ?? a}</span>
          </div>
        ))}
      </div>
        </>
      )}

      {show("s11") && (
        <>
      <h3 className="mt-7 border-t border-navy-800/10 pt-5 font-display text-[15px] font-semibold text-navy-900">
        {d.s11.title}
      </h3>
      <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
        <FieldValue label={d.s11.signerName} value={data.section11.signerName} />
        <FieldValue label={d.s11.signerRole} value={data.section11.signerRole} />
        <FieldValue label={d.s11.signDate} value={data.section11.signedDate} />
        <FieldValue label={d.s11.signature} value={data.section11.signatureConsent ? t("common.yes") : t("common.no")} />
      </div>
      {(data.section11.signatureDataUrl || signatureDoc) && (
        <div className="mt-4 inline-flex flex-col overflow-hidden rounded-xl border border-navy-800/10 bg-bone-50">
          <div className="px-5 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- dynamic admin proxy needs auth cookies, next/image can't fetch it */}
            <img
              src={
                signatureDoc
                  ? `/api/admin/doc/${regId}/${signatureDoc.id}`
                  : data.section11.signatureDataUrl
              }
              alt="Firma del proveedor"
              className="h-24 object-contain"
            />
          </div>
          {signatureDoc && (
            <Link
              href={`/admin/suppliers/${regId}/docs`}
              className="inline-flex items-center gap-2 border-t border-navy-800/10 bg-white px-3 py-2 text-[11.5px] font-medium text-navy-700 underline decoration-navy-700/30 underline-offset-2 transition-colors hover:decoration-navy-700"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
              {t("admin.detail.signatureStored")}
            </Link>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
}