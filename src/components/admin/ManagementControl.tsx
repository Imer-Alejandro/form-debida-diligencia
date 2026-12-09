"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, Input, Select } from "@/components/ui";
import { useDict, useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/utils";
import { formatElapsedDuration } from "@/lib/process-timing";
import { riskTone, statusTone } from "./tones";
import type { RegistrationStatus, RiskLevel } from "@/lib/types";

interface ManagementComment {
  id: number;
  notes: string | null;
  created_at: string;
}

interface ManagementReview {
  id: string;
  department: string;
  departmentName: string;
  status: string;
  requestedAt: string;
  receivedAt: string | null;
  dueAt: string | null;
  respondedAt: string | null;
  remainingSlaSeconds: number | null;
  slaBusinessDays: number;
  responseStatus: string | null;
  comments: ManagementComment[];
}

interface ManagementSupplier {
  id: string;
  name: string;
  reference: string | null;
  status: RegistrationStatus;
  risk: RiskLevel;
  country: string | null;
  providerType: string | null;
  invitedAt: string | null;
  submittedAt: string | null;
  updatedAt: string;
  uploadedDocuments: number;
  requiredDocuments: number;
  firstService: {
    serviceDate: string | null;
    description: string | null;
    purchaseOrder: string | null;
    owner: string | null;
  } | null;
  reviews: ManagementReview[];
}

interface StageTiming {
  key: string;
  averageSeconds: number | null;
  waiting: number;
}

export interface ManagementControlData {
  firstServiceUnavailable: boolean;
  suppliers: ManagementSupplier[];
  metrics: {
    total: number;
    waitingForSupplier: number;
    purchasingReview: number;
    departmentReview: number;
    pendingApproval: number;
    firstServicePending: number;
    overdueReviews: number;
    completedLate: number;
    completedOnTime: number;
  };
  stageTimings: StageTiming[];
}

const STATUSES: RegistrationStatus[] = [
  "BORRADOR",
  "PENDIENTE",
  "EN_REVISION",
  "SOLICITUD_CAMBIOS",
  "PENDIENTE_APROBACION",
  "APROBADO",
  "APROBADO_CONDICIONES",
  "RECHAZADO",
];

function getReviewSlaState(review: ManagementReview, now: number) {
  if (review.status === "COMPLETED") {
    if (!review.dueAt || !review.respondedAt) return "unknown";
    return Date.parse(review.respondedAt) <= Date.parse(review.dueAt)
      ? "onTime"
      : "late";
  }
  if (review.status === "INFO_REQUESTED") return "paused";
  if (review.status === "REQUESTED") return "notStarted";
  return review.dueAt && Date.parse(review.dueAt) < now ? "overdue" : "onTime";
}

function SlaChip({
  state,
  t,
}: {
  state: string;
  t: (key: string) => string;
}) {
  const styles: Record<string, string> = {
    onTime: "border-emerald-200 bg-emerald-50 text-emerald-800",
    late: "border-rose-200 bg-rose-50 text-rose-800",
    overdue: "border-rose-200 bg-rose-50 text-rose-800",
    paused: "border-amber-200 bg-amber-50 text-amber-800",
    notStarted: "border-slate-200 bg-slate-50 text-slate-600",
    unknown: "border-slate-200 bg-slate-50 text-slate-600",
  };
  return (
    <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${styles[state]}`}>
      {t(`admin.managementControl.sla.${state}`)}
    </span>
  );
}

function DepartmentReviewCard({
  review,
  now,
}: {
  review: ManagementReview;
  now: number | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<"saved" | "failed" | "mailFailed" | "mailSkipped" | null>(null);
  const state = now === null ? "unknown" : getReviewSlaState(review, now);
  const waitingSla =
    review.status === "IN_REVIEW" || review.status === "INFO_REQUESTED";

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/department-reviews/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId: review.id, comment }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) throw new Error("comment_failed");
      setComment("");
      setNotice(
        result.notification === "failed"
          ? "mailFailed"
          : result.notification === "skipped"
            ? "mailSkipped"
            : "saved"
      );
      router.refresh();
    } catch {
      setNotice("failed");
    } finally {
      setSaving(false);
    }
  };

  const text = (key: string) => t(`admin.managementControl.${key}` as never);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-800">{review.departmentName}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {text(`reviewStatus.${review.status}`)} · {review.slaBusinessDays} {text("businessDays")}
          </p>
        </div>
        <SlaChip state={state} t={text} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span>{text("requested")}: {formatDate(review.requestedAt)}</span>
        {review.dueAt && <span>{text("deadline")}: {formatDate(review.dueAt)}</span>}
        {waitingSla && review.remainingSlaSeconds !== null && (
          <span>{formatElapsedDuration(review.remainingSlaSeconds)}</span>
        )}
        {review.responseStatus && <span>{text("reviewResult")}: {review.responseStatus}</span>}
        <Link
          href={`/admin/reviews/${review.id}`}
          className="font-semibold text-navy-800 underline underline-offset-2"
        >
          {text("openReview")}
        </Link>
      </div>
      {review.comments.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          {review.comments.map((item) => (
            <div key={item.id} className="rounded-lg bg-indigo-50/70 px-3 py-2">
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-indigo-950">
                {item.notes}
              </p>
              <time className="mt-1 block text-[10px] text-indigo-700">
                {text("managementComment")} · {formatDate(item.created_at)}
              </time>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={(event) => void submitComment(event)} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Input
          value={comment}
          maxLength={2000}
          minLength={5}
          required
          onChange={(event) => setComment(event.target.value)}
          placeholder={text("commentPlaceholder")}
          aria-label={`${text("commentTitle")}: ${review.departmentName}`}
        />
        <button
          type="submit"
          disabled={saving || comment.trim().length < 5}
          className="h-11 shrink-0 rounded-xl bg-navy-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? t("common.loading") : text("commentButton")}
        </button>
      </form>
      {notice && (
        <p
          className={`mt-2 text-xs ${notice === "failed" || notice === "mailFailed" ? "text-rose-700" : "text-emerald-700"}`}
          role={notice === "failed" || notice === "mailFailed" ? "alert" : "status"}
        >
          {text(`commentNotice.${notice}`)}
        </p>
      )}
    </div>
  );
}

export function ManagementControl({
  data,
}: {
  data: ManagementControlData;
}) {
  const dict = useDict();
  const { lang, t } = useI18n();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    updateNow();
    const interval = window.setInterval(updateNow, 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const text = (key: string) => t(`admin.managementControl.${key}` as never);
  const statuses = dict.statuses as Record<string, string>;
  const risks = dict.risk as Record<string, string>;

  const visibleSuppliers = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return data.suppliers.filter((supplier) => {
      const matchesStatus = !statusFilter || supplier.status === statusFilter;
      const matchesQuery =
        !normalizedQuery ||
        `${supplier.name} ${supplier.reference ?? ""} ${supplier.country ?? ""}`
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      return matchesStatus && matchesQuery;
    });
  }, [data.suppliers, query, statusFilter]);
  const maxDuration = Math.max(
    1,
    ...data.stageTimings.map((stage) => stage.averageSeconds ?? 0)
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-teal-700">
            {text("eyebrow")}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            {text("title")}
          </h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
            {text("subtitle")}
          </p>
        </div>
        <Link
          href="/admin/suppliers?queue=approval"
          className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-navy-800 shadow-2xs transition-colors hover:bg-slate-50"
        >
          {text("approvalQueue")} · {data.metrics.pendingApproval}
        </Link>
      </header>

      {data.firstServiceUnavailable && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {text("firstServiceUnavailable")}
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["total", data.metrics.total, "text-navy-900"],
          ["waitingForSupplier", data.metrics.waitingForSupplier, "text-amber-700"],
          ["purchasingReview", data.metrics.purchasingReview, "text-sky-700"],
          ["departmentReview", data.metrics.departmentReview, "text-indigo-700"],
          ["pendingApproval", data.metrics.pendingApproval, "text-violet-700"],
          ["firstServicePending", data.metrics.firstServicePending, "text-teal-700"],
          ["overdueReviews", data.metrics.overdueReviews, "text-rose-700"],
          ["completedLate", data.metrics.completedLate, "text-orange-700"],
          ["completedOnTime", data.metrics.completedOnTime, "text-emerald-700"],
        ].map(([key, value, color]) => (
          <article
            key={String(key)}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
          >
            <p className="text-xs font-medium text-slate-500">{text(String(key))}</p>
            <p className={`mt-2 font-display text-3xl font-bold tabular-nums ${color}`}>
              {value}
            </p>
          </article>
        ))}
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="font-display text-[15px] font-bold text-slate-900">
            {text("flowTitle")}
          </h2>
          <p className="mt-1 text-xs text-slate-500">{text("flowHelp")}</p>
          <div className="mt-5 grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ["flowSupplier", data.metrics.waitingForSupplier],
              ["flowPurchasing", data.metrics.purchasingReview],
              ["flowDepartments", data.metrics.departmentReview],
              ["flowManagement", data.metrics.pendingApproval],
              ["flowApproved", data.suppliers.filter((supplier) =>
                ["APROBADO", "APROBADO_CONDICIONES"].includes(supplier.status)
              ).length],
              ["flowFirstService", data.suppliers.filter((supplier) => supplier.firstService).length],
            ].map(([key, value], index) => (
              <div key={String(key)} className="relative rounded-xl bg-slate-50 px-3 py-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <p className="mt-2 text-[11px] leading-snug text-slate-600">{text(String(key))}</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-navy-900">{value}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="font-display text-[15px] font-bold text-slate-900">
            {text("timingsTitle")}
          </h2>
          <div className="mt-4 space-y-4">
            {data.stageTimings.map((stage) => (
              <div key={stage.key}>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-slate-700">{text(`stage.${stage.key}`)}</span>
                  <span className="tabular-nums text-slate-500">
                    {stage.averageSeconds === null
                      ? text("noTimingData")
                      : formatElapsedDuration(stage.averageSeconds, lang)}
                    {" · "}
                    {text("waitingCount")}: {stage.waiting}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-600"
                    style={{
                      width: `${stage.averageSeconds === null ? 0 : Math.max(4, Math.round((stage.averageSeconds / maxDuration) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[10px] text-slate-400">{text("timingsFootnote")}</p>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              {text("supplierPortfolio")}
            </h2>
            <p className="mt-1 text-xs text-slate-500">{text("portfolioHelp")}</p>
          </div>
          <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-[minmax(230px,1fr)_220px]">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={text("search")}
              aria-label={text("search")}
            />
            <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">{text("allStatuses")}</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statuses[status] ?? status}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {visibleSuppliers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500">
            {text("empty")}
          </div>
        ) : (
          visibleSuppliers.map((supplier) => {
            const approved = ["APROBADO", "APROBADO_CONDICIONES"].includes(supplier.status);
            const pendingApproval = supplier.status === "PENDIENTE_APROBACION";
            const docsComplete =
              supplier.requiredDocuments > 0 &&
              supplier.uploadedDocuments >= supplier.requiredDocuments;
            return (
              <article
                key={supplier.id}
                className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white">
                      {supplier.name.slice(0, 2).toLocaleUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-lg font-bold text-slate-900">
                        {supplier.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {supplier.reference ?? "—"} · {supplier.country ?? "—"} · {supplier.providerType ?? "—"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={riskTone(supplier.risk)} withDot>
                      {risks[supplier.risk] ?? supplier.risk}
                    </Badge>
                    <Badge tone={statusTone(supplier.status)} withDot>
                      {statuses[supplier.status] ?? supplier.status}
                    </Badge>
                    <Link
                      href={`/admin/suppliers/${supplier.id}`}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-navy-800 hover:bg-slate-50"
                    >
                      {pendingApproval ? text("reviewAndApprove") : text("open360")}
                    </Link>
                  </div>
                </div>

                <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-4 sm:px-6">
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {text("documentStatus")}
                    </p>
                    <p className={`mt-1.5 text-sm font-semibold ${docsComplete ? "text-emerald-700" : "text-amber-700"}`}>
                      {supplier.uploadedDocuments}/{supplier.requiredDocuments} ·{" "}
                      {docsComplete ? text("documentsComplete") : text("documentsPending")}
                    </p>
                    <Link
                      href={`/admin/suppliers/${supplier.id}/docs`}
                      className="mt-1 inline-block text-[11px] font-semibold text-navy-800 underline"
                    >
                      {text("openDocuments")}
                    </Link>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {text("activityTimeline")}
                    </p>
                    <p className="mt-1.5 text-xs text-slate-700">
                      {text("invited")}: {supplier.invitedAt ? formatDate(supplier.invitedAt) : "—"}
                    </p>
                    <p className="mt-1 text-xs text-slate-700">
                      {text("submitted")}: {supplier.submittedAt ? formatDate(supplier.submittedAt) : "—"}
                    </p>
                    <p className="mt-1 text-xs text-slate-700">
                      {text("lastActivity")}: {formatDate(supplier.updatedAt)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5 sm:col-span-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {text("firstService")}
                    </p>
                    {supplier.firstService ? (
                      <div className="mt-1.5 grid gap-x-4 gap-y-1 text-xs text-slate-700 sm:grid-cols-2">
                        <p>{text("serviceDate")}: {supplier.firstService.serviceDate ?? "—"}</p>
                        <p>{text("purchaseOrder")}: {supplier.firstService.purchaseOrder ?? "—"}</p>
                        <p>{text("serviceDescription")}: {supplier.firstService.description ?? "—"}</p>
                        <p>{text("responsible")}: {supplier.firstService.owner ?? "—"}</p>
                      </div>
                    ) : (
                      <p className={`mt-1.5 text-xs font-semibold ${approved ? "text-amber-700" : "text-slate-500"}`}>
                        {approved ? text("firstServicePendingLabel") : text("firstServiceAfterApproval")}
                      </p>
                    )}
                  </div>
                </div>

                {supplier.reviews.length > 0 && (
                  <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 p-5 sm:px-6">
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {text("departmentProgress")}
                      </h4>
                      <span className="text-[11px] text-slate-400">
                        {supplier.reviews.length} {text("departments")}
                      </span>
                    </div>
                    {supplier.reviews.map((review) => (
                    <DepartmentReviewCard key={review.id} review={review} now={now} />
                    ))}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
