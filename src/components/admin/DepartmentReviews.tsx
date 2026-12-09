"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Select, Textarea } from "@/components/ui";
import { useDict, useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/utils";
import { elapsedSeconds, formatElapsedDuration } from "@/lib/process-timing";
import {
  criteriaForDepartment,
  summarizeScores,
  type ScoreBand,
} from "@/lib/department-criteria";
import {
  getDepartmentSlaCompliance,
  getSlaDurationParts,
  type DepartmentReviewStatus,
} from "@/lib/department-sla";

export interface DepartmentReviewView {
  id: string;
  registration_id: string;
  department: string;
  request_reason: string | null;
  status: DepartmentReviewStatus;
  requested_at: string;
  sent_at: string | null;
  received_at: string | null;
  due_at: string | null;
  remaining_sla_seconds: number | null;
  paused_at: string | null;
  response_status: "APPROVED" | "OBSERVATIONS" | "REJECTED" | null;
  response_notes: string | null;
  scores: Record<string, number> | null;
  score_average: number | null;
  score_band: ScoreBand | null;
  responded_at: string | null;
  last_escalated_at: string | null;
  escalation_count: number;
  managementComments?: { id: number; notes: string | null; created_at: string }[];
  supplier_registrations: { company_name: string | null; reference_no: string | null };
  review_departments: { name: string; sla_business_days?: number };
}

const BAND_STYLES: Record<ScoreBand, string> = {
  POSITIVE: "bg-emerald-100 text-emerald-700",
  NEUTRAL: "bg-amber-100 text-amber-800",
  NEGATIVE: "bg-rose-100 text-rose-700",
};

type CriteriaLabels = {
  scoreTitle: string;
  scoreHint: string;
  scoreStrong: string;
  scoreWeak: string;
  bands: Record<ScoreBand, string>;
};

function CriteriaScoring({
  criteria,
  lang,
  labels,
  values,
  onChange,
  disabled = false,
}: {
  criteria: { id: string; es: string; en: string }[];
  lang: "es" | "en";
  labels: CriteriaLabels;
  values: Record<string, number>;
  onChange: (criterionId: string, value: number) => void;
  disabled?: boolean;
}) {
  if (criteria.length === 0) return null;
  const summary = summarizeScores(null, values);
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <p className="text-xs font-semibold text-slate-700">{labels.scoreTitle}</p>
      <p className="mt-0.5 text-[11px] text-slate-500">{labels.scoreHint}</p>
      <div className="mt-2 space-y-2">
        {criteria.map((criterion) => (
          <div
            key={criterion.id}
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"
          >
            <span className="min-w-0 flex-1">
              {lang === "en" ? criterion.en : criterion.es}
            </span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(criterion.id, value)}
                  aria-pressed={values[criterion.id] === value}
                  className={`h-7 w-7 rounded-md border text-[11.5px] font-semibold transition-colors ${
                    values[criterion.id] === value
                      ? "border-navy-800 bg-navy-800 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-navy-300"
                  } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
        <span>{labels.scoreWeak}</span>
        <span>{labels.scoreStrong}</span>
      </div>
      {summary && (
        <div className="mt-3 flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">
            {labels.scoreTitle}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${BAND_STYLES[summary.band]}`}
          >
            {labels.bands[summary.band]} · {summary.average}/5
          </span>
        </div>
      )}
    </div>
  );
}

export function DepartmentReviews({
  reviews,
  canSend,
  canAct,
  userDepartment,
  heading,
  queueHref,
}: {
  reviews: DepartmentReviewView[];
  canSend: boolean;
  canAct: boolean;
  userDepartment: string | null;
  heading?: string;
  queueHref?: string;
}) {
  const dict = useDict();
  const { lang } = useI18n();
  const t = dict.admin.departmentReviews;
  const router = useRouter();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [responseStatuses, setResponseStatuses] = useState<Record<string, string>>({});
  const [scores, setScores] = useState<Record<string, Record<string, number>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => setNow(Date.now()), 0);
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!reviews.some((review) => review.status === "IN_REVIEW")) return;
    const timer = window.setInterval(() => router.refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [reviews, router]);

  const act = async (review: DepartmentReviewView, action: string) => {
    setBusyId(review.id);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/department-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: review.id,
          action,
          notes: notes[review.id] ?? "",
          responseStatus: responseStatuses[review.id] ?? "",
          scores: scores[review.id] ?? null,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        setMessage(
          result?.error === "department_email_not_configured"
            ? t.emailNotConfigured
            : result?.error === "reviewer_access_not_ready"
              ? t.reviewerAccessNotReady
            : t.actionFailed
        );
        return;
      }
      setMessage(t.actionSaved);
      setNotes((current) => ({ ...current, [review.id]: "" }));
      router.refresh();
    } catch {
      setMessage(t.actionFailed);
    } finally {
      setBusyId(null);
    }
  };

  const renderEvaluationForm = (
    review: DepartmentReviewView,
    disabled: boolean
  ) => (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">
          {t.evaluationFormTitle}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          {t.evaluationFormHelp}
        </p>
        {disabled && (
          <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-900">
            {t.evaluationFormLocked}
          </p>
        )}
      </div>
      <CriteriaScoring
        criteria={criteriaForDepartment(review.department)}
        lang={lang}
        labels={t}
        values={scores[review.id] ?? {}}
        disabled={disabled}
        onChange={(criterionId, value) =>
          setScores((current) => ({
            ...current,
            [review.id]: {
              ...(current[review.id] ?? {}),
              [criterionId]: value,
            },
          }))
        }
      />
      <Textarea
        rows={4}
        disabled={disabled}
        value={notes[review.id] ?? ""}
        onChange={(event) =>
          setNotes((current) => ({
            ...current,
            [review.id]: event.target.value,
          }))
        }
        placeholder={t.responseNotes}
      />
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-start">
        <Select
          disabled={disabled}
          value={responseStatuses[review.id] ?? ""}
          onChange={(event) =>
            setResponseStatuses((current) => ({
              ...current,
              [review.id]: event.target.value,
            }))
          }
        >
          <option value="">{t.selectResponse}</option>
          <option value="APPROVED">{t.responses.APPROVED}</option>
          <option value="OBSERVATIONS">{t.responses.OBSERVATIONS}</option>
          <option value="REJECTED">{t.responses.REJECTED}</option>
        </Select>
        <Button
          className="w-full md:w-auto"
          variant="secondary"
          size="sm"
          disabled={
            disabled ||
            busyId === review.id ||
            (notes[review.id] ?? "").trim().length < 10
          }
          onClick={() => void act(review, "REQUEST_INFO")}
        >
          {t.requestInformation}
        </Button>
        <Button
          className="w-full md:w-auto"
          size="sm"
          disabled={
            disabled ||
            busyId === review.id ||
            !(responseStatuses[review.id] ?? "") ||
            (notes[review.id] ?? "").trim().length < 10
          }
          onClick={() => void act(review, "RESPOND")}
        >
          {t.submitResponse}
        </Button>
      </div>
    </section>
  );

  if (reviews.length === 0) {
    return (
      <p className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
        {t.empty}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {(heading || queueHref) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {heading && (
            <h1 className="font-display text-xl font-semibold tracking-tight text-navy-900">
              {heading}
            </h1>
          )}
          {queueHref && (
            <Link
              href={queueHref}
              className="text-xs font-semibold text-navy-800 underline underline-offset-2"
            >
              ← {t.title}
            </Link>
          )}
        </div>
      )}
      {message && (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          {message}
        </p>
      )}
      {reviews.map((review) => {
        const canActOnReview =
          canAct &&
          (userDepartment === null || userDepartment === review.department);
        const isOverdue =
          review.status === "IN_REVIEW" &&
          Boolean(review.due_at) &&
          now !== null &&
          Date.parse(review.due_at ?? "") < now;
        const remaining = getSlaDurationParts(review.remaining_sla_seconds);
        const remainingLabel = remaining
          ? t.remainingTime
              .replace("{days}", String(remaining.days))
              .replace("{hours}", String(remaining.hours))
              .replace("{minutes}", String(remaining.minutes))
          : t.slaUnknown;
        const progressPercent =
          review.remaining_sla_seconds === null
            ? null
            : Math.min(
                100,
                Math.max(
                  0,
                  Math.round(
                    (1 -
                      Math.max(0, review.remaining_sla_seconds) /
                        ((review.review_departments?.sla_business_days ?? 3) *
                          24 *
                          60 *
                          60)) *
                      100
                  )
                )
              );
        const slaCompliance =
          review.status === "COMPLETED"
            ? getDepartmentSlaCompliance(review.due_at, review.responded_at)
            : null;
        const responseDuration =
          now === null && !review.responded_at
            ? null
            : elapsedSeconds(
                review.received_at ?? review.sent_at,
                review.responded_at,
                now ?? 0
              );
        const slaMissed = isOverdue || slaCompliance === "LATE";
        const company =
          review.supplier_registrations?.company_name ?? review.registration_id;
        const statusLabel =
          review.status === "REQUESTED" && review.sent_at
            ? t.awaitingReviewer
            : t.statuses[review.status];
        return (
          <article
            key={review.id}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-900">
                  <Link
                    className="hover:text-navy-800 hover:underline"
                    href={`/admin/reviews/${review.id}`}
                  >
                    {company}
                  </Link>
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {review.supplier_registrations?.reference_no ?? "—"} ·{" "}
                  {review.review_departments?.name ?? review.department}
                </p>
                {review.request_reason && (
                  <p className="mt-2 text-sm text-slate-700">{review.request_reason}</p>
                )}
                <Link
                  className="mt-2 inline-block text-xs font-semibold text-navy-800 underline underline-offset-2"
                  href={`/admin/suppliers/${review.registration_id}/docs`}
                >
                  {t.openSupplierDocuments}
                </Link>
                <span className="mx-2 text-slate-300">·</span>
                <Link
                  className="mt-2 inline-block text-xs font-semibold text-navy-800 underline underline-offset-2"
                  href={`/admin/reviews/${review.id}`}
                >
                  {t.openCase}
                </Link>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  slaMissed
                    ? "bg-rose-100 text-rose-700"
                    : review.status === "COMPLETED"
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {isOverdue ? t.overdue : statusLabel}
              </span>
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-3 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <dt className="font-semibold">{t.sent}</dt>
                <dd>{review.sent_at ? formatDate(review.sent_at) : "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold">{t.received}</dt>
                <dd>{review.received_at ? formatDate(review.received_at) : "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold">{t.due}</dt>
                <dd>{review.due_at ? formatDate(review.due_at) : "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold">
                  {review.status === "COMPLETED" ? t.slaCompliance : t.remaining}
                </dt>
                <dd>
                  {slaCompliance === "ON_TIME" ? (
                    <span className="font-semibold text-emerald-700">
                      {t.completedOnTime}
                    </span>
                  ) : slaCompliance === "LATE" ? (
                    <span className="font-semibold text-rose-700">
                      {t.completedLate}
                    </span>
                  ) : slaCompliance === "UNKNOWN" ? (
                    <span>{t.slaUnknown}</span>
                  ) : review.status === "INFO_REQUESTED" ? (
                    t.paused.replace("{time}", remainingLabel)
                  ) : review.status === "IN_REVIEW" ? (
                    remainingLabel
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">
                  {review.status === "COMPLETED" ? t.completedAt : t.escalations}
                </dt>
                <dd>
                  {review.status === "COMPLETED"
                    ? review.responded_at
                      ? formatDate(review.responded_at)
                      : "—"
                    : review.escalation_count > 0
                      ? `${review.escalation_count} · ${review.last_escalated_at ? formatDate(review.last_escalated_at) : "—"}`
                      : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">{t.responseTime}</dt>
                <dd>{formatElapsedDuration(responseDuration, lang)}</dd>
              </div>
            </dl>
            {(review.status === "IN_REVIEW" ||
              review.status === "INFO_REQUESTED") && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700">
                    {t.slaProgressTitle}
                  </span>
                  <span className="tabular-nums text-slate-600">
                    {review.status === "INFO_REQUESTED"
                      ? t.paused.replace("{time}", remainingLabel)
                      : isOverdue
                        ? t.overdue
                        : remainingLabel}
                  </span>
                </div>
                <div
                  className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"
                  role="progressbar"
                  aria-label={t.slaProgressTitle}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPercent ?? 0}
                >
                  <div
                    className={`h-full rounded-full transition-[width] ${
                      isOverdue
                        ? "bg-rose-500"
                        : review.status === "INFO_REQUESTED"
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                    }`}
                    style={{ width: `${progressPercent ?? 0}%` }}
                  />
                </div>
              </div>
            )}
            {(review.managementComments?.length ?? 0) > 0 && (
              <section className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-900">
                  {t.managementComments}
                </h3>
                <ul className="mt-2 space-y-2">
                  {review.managementComments?.map((comment) => (
                    <li
                      key={comment.id}
                      className="rounded-lg border border-indigo-100 bg-white/80 p-3"
                    >
                      <p className="whitespace-pre-wrap text-sm text-slate-800">
                        {comment.notes}
                      </p>
                      <time className="mt-2 block text-[11px] text-slate-500">
                        {formatDate(comment.created_at)}
                      </time>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {review.status === "COMPLETED" ? (
              <div className="mt-4 space-y-3">
                <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
                  {t.response}: {review.response_status} — {review.response_notes}
                </div>
                {review.score_band && (
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-600">
                        {t.scoreTitle}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${BAND_STYLES[review.score_band]}`}
                      >
                        {t.bands[review.score_band]}
                        {review.score_average !== null
                          ? ` · ${review.score_average}/5`
                          : ""}
                      </span>
                    </div>
                    <ul className="mt-2 space-y-1 text-xs text-slate-600">
                      {criteriaForDepartment(review.department).map((criterion) => {
                        const value = review.scores?.[criterion.id];
                        if (typeof value !== "number") return null;
                        return (
                          <li key={criterion.id} className="flex justify-between gap-3">
                            <span>{lang === "en" ? criterion.en : criterion.es}</span>
                            <span className="font-semibold tabular-nums">{value}/5</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            ) : canSend &&
              review.status === "REQUESTED" &&
              !review.sent_at ? (
              <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-4">
                <p className="text-sm font-semibold text-sky-950">
                  {t.dispatchReadyTitle}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-sky-900">
                  {t.dispatchReadyHelp}
                </p>
                <Button
                  className="mt-3"
                  size="sm"
                  disabled={busyId === review.id}
                  onClick={() => void act(review, "SEND")}
                >
                  {t.send}
                </Button>
              </div>
            ) : canActOnReview &&
              review.status === "REQUESTED" &&
              review.sent_at ? (
              <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <p className="text-sm font-semibold text-blue-950">
                  {t.receiptConfirmationTitle}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-blue-900">
                  {t.receiptConfirmationHelp.replace(
                    "{days}",
                    String(review.review_departments?.sla_business_days ?? 3)
                  )}
                </p>
                <Button
                  className="mt-3"
                  size="sm"
                  disabled={busyId === review.id}
                  onClick={() => void act(review, "RECEIVE")}
                >
                  {t.confirmCompleteReceipt}
                </Button>
                <div className="mt-4">
                  {renderEvaluationForm(review, true)}
                </div>
              </div>
            ) : canActOnReview && review.status === "IN_REVIEW" ? (
              <div className="mt-4">{renderEvaluationForm(review, false)}</div>
            ) : canActOnReview && review.status === "INFO_REQUESTED" ? (
              <section className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-semibold text-amber-950">
                  {t.informationRequestedTitle}
                </p>
                <p className="rounded-lg bg-white/80 p-3 text-sm leading-relaxed text-amber-950">
                  {review.response_notes || t.informationRequestedHelp}
                </p>
                <Button
                  size="sm"
                  disabled={busyId === review.id}
                  onClick={() => void act(review, "RESUME")}
                >
                  {t.resume}
                </Button>
              </section>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
