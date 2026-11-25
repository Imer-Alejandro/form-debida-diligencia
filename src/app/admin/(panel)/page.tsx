import Link from "next/link";
import { requireStaffAccess } from "@/lib/admin-guard";
import type { RegistrationRow, RiskLevel, RegistrationStatus } from "@/lib/types";
import {
  Dashboard,
  type DashboardFilters,
  type DashboardPeriod,
  type StatPoint,
} from "@/components/admin/Dashboard";
import { ALL_RISKS, ALL_STATUSES, COUNTRIES, PROVIDER_TYPES } from "@/components/admin/tones";
import { averageSeconds, elapsedSeconds } from "@/lib/process-timing";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase } = await requireStaffAccess();
  const params = await searchParams;
  const periodParam = getParam(params.period);
  const period: DashboardPeriod = ["12m", "all", "custom"].includes(periodParam)
    ? (periodParam as DashboardPeriod)
    : "6m";
  const filters: DashboardFilters = {
    period,
    from: period === "custom" ? validDate(getParam(params.from)) : "",
    to: period === "custom" ? validDate(getParam(params.to)) : "",
    status: ALL_STATUSES.find((value) => value === getParam(params.status)) ?? "",
    risk: ALL_RISKS.find((value) => value === getParam(params.risk)) ?? "",
    type: PROVIDER_TYPES.find((value) => value === getParam(params.type)) ?? "",
    country: COUNTRIES.find((value) => value === getParam(params.country)) ?? "",
  };
  const now = new Date();
  const monthsToShow = period === "6m" ? 6 : 12;
  const startDate = filters.from
    ? new Date(`${filters.from}T00:00:00.000Z`)
    : period === "all" || period === "custom"
      ? null
      : new Date(now.getFullYear(), now.getMonth() - monthsToShow + 1, 1);
  const endDate = filters.to ? new Date(`${filters.to}T00:00:00.000Z`) : null;
  const endExclusive = endDate ? new Date(endDate.getTime() + 24 * 60 * 60 * 1000) : null;
  const invalidDateRange = Boolean(startDate && endDate && startDate > endDate);

  let regs: Pick<
    RegistrationRow,
    | "id"
    | "reference_no"
    | "company_name"
    | "commercial_name"
    | "provider_type"
    | "status"
    | "risk_level"
    | "country"
    | "created_at"
    | "submitted_at"
    | "invitation_token"
  >[] = [];

  if (!invalidDateRange) {
    let registrationsQuery = supabase
      .from("supplier_registrations")
      .select(
        "id, reference_no, company_name, commercial_name, provider_type, status, risk_level, country, created_at, submitted_at, invitation_token"
      )
      .order("created_at", { ascending: false })
      .limit(500);
    if (startDate) registrationsQuery = registrationsQuery.gte("created_at", startDate.toISOString());
    if (endExclusive) registrationsQuery = registrationsQuery.lt("created_at", endExclusive.toISOString());
    if (filters.status) registrationsQuery = registrationsQuery.eq("status", filters.status);
    if (filters.risk) registrationsQuery = registrationsQuery.eq("risk_level", filters.risk);
    if (filters.type) registrationsQuery = registrationsQuery.eq("provider_type", filters.type);
    if (filters.country) registrationsQuery = registrationsQuery.eq("country", filters.country);

    const { data } = await registrationsQuery;
    regs = (data ?? []) as typeof regs;
  }

  const total = regs.length;
  const byStatus = countBy(regs.map((r) => r.status));
  const byRisk = countBy(regs.map((r) => r.risk_level));
  const byCountry = countBy(regs.map((r) => r.country || "—"));
  const byType = countBy(regs.map((r) => r.provider_type || "OTRO"));
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const thisMonth = regs.filter((r) => r.created_at >= firstOfMonth).length;

  let docsCount = 0;
  if (regs.length > 0) {
    const { count } = await supabase
      .from("registration_documents")
      .select("*", { count: "exact", head: true })
      .in("registration_id", regs.map((registration) => registration.id));
    docsCount = count ?? 0;
  }

  const monthly: { label: string; count: number }[] = [];
  const monthlyTimeline: { label: string; created: number; approved: number }[] = [];
  const chartEnd = endDate ?? now;
  const chartMonths =
    period === "custom" && startDate
      ? Math.max(
          1,
          Math.min(
            12,
            (chartEnd.getFullYear() - startDate.getFullYear()) * 12 +
              chartEnd.getMonth() -
              startDate.getMonth() +
              1
          )
        )
      : monthsToShow;

  for (let i = chartMonths - 1; i >= 0; i--) {
    const d = new Date(chartEnd.getFullYear(), chartEnd.getMonth() - i, 1);
    const start = new Date(d.getFullYear(), d.getMonth(), 1);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    const inMonth = regs.filter((r) => {
      const c = new Date(r.created_at);
      return c >= start && c < end;
    });
    const label = start.toLocaleDateString("es", { month: "short" });
    monthly.push({
      label,
      count: inMonth.length,
    });
    monthlyTimeline.push({
      label,
      created: inMonth.length,
      approved: inMonth.filter(
        (r) => r.status === "APROBADO" || r.status === "APROBADO_CONDICIONES"
      ).length,
    });
  }

  const approvedCount = (byStatus.APROBADO ?? 0) + (byStatus.APROBADO_CONDICIONES ?? 0);
  const reviewedCount = total - (byStatus.BORRADOR ?? 0);
  const complianceRate =
    reviewedCount > 0
      ? Math.round((approvedCount / reviewedCount) * 100)
      : total > 0
        ? Math.round((approvedCount / total) * 100)
        : 0;

  const complianceStats = {
    rate: complianceRate,
    approved: approvedCount,
    inReview: (byStatus.EN_REVISION ?? 0) + (byStatus.PENDIENTE ?? 0),
    changes: byStatus.SOLICITUD_CAMBIOS ?? 0,
    rejected: byStatus.RECHAZADO ?? 0,
  };

  const registrationIds = regs.map((registration) => registration.id);
  const invitationTokens = [
    ...new Set(regs.map((registration) => registration.invitation_token).filter(Boolean)),
  ];
  const [invitationResult, evaluationResult, departmentResult] = await Promise.all([
    invitationTokens.length
      ? supabase
          .from("invitations")
          .select("token, created_at")
          .in("token", invitationTokens)
      : Promise.resolve({ data: [], error: null }),
    registrationIds.length
      ? supabase
          .from("supplier_evaluations")
          .select("registration_id, outcome, created_at")
          .in("registration_id", registrationIds)
      : Promise.resolve({ data: [], error: null }),
    registrationIds.length
      ? supabase
          .from("department_reviews")
          .select("registration_id, status, sent_at, received_at, responded_at")
          .eq("required", true)
          .in("registration_id", registrationIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (invitationResult.error) {
    console.error("Could not load invitation start times:", invitationResult.error.message);
  }
  if (evaluationResult.error) {
    console.error("Could not load purchasing evaluation times:", evaluationResult.error.message);
  }
  if (departmentResult.error) {
    console.error("Could not load department response times:", departmentResult.error.message);
  }

  const invitationStarts = new Map(
    (invitationResult.data ?? []).map((invitation) => [invitation.token, invitation.created_at])
  );
  const finalOutcomes = new Set(["APROBADO", "APROBADO_CONDICIONES", "RECHAZADO"]);
  const finalEvaluationTimes = new Map<string, string>();
  for (const evaluation of evaluationResult.data ?? []) {
    const registration = regs.find((item) => item.id === evaluation.registration_id);
    if (
      !registration?.submitted_at ||
      !finalOutcomes.has(evaluation.outcome) ||
      Date.parse(evaluation.created_at) < Date.parse(registration.submitted_at)
    ) {
      continue;
    }
    const current = finalEvaluationTimes.get(evaluation.registration_id);
    if (!current || Date.parse(evaluation.created_at) < Date.parse(current)) {
      finalEvaluationTimes.set(evaluation.registration_id, evaluation.created_at);
    }
  }
  const supplierDurations = regs.flatMap((registration) => {
    if (!registration.submitted_at) return [];
    const seconds = elapsedSeconds(
      invitationStarts.get(registration.invitation_token),
      registration.submitted_at
    );
    return seconds === null ? [] : [seconds];
  });
  const purchasingDurations = regs.flatMap((registration) => {
    if (!registration.submitted_at) return [];
    const completedAt = finalEvaluationTimes.get(registration.id);
    const seconds = elapsedSeconds(registration.submitted_at, completedAt);
    return seconds === null || !completedAt ? [] : [seconds];
  });
  const departmentRows = departmentResult.data ?? [];
  const departmentDurations = departmentRows.flatMap((review) => {
    if (review.status !== "COMPLETED" || !review.responded_at) return [];
    const seconds = elapsedSeconds(review.received_at ?? review.sent_at, review.responded_at);
    return seconds === null ? [] : [seconds];
  });
  const processTimings = {
    supplierAverageSeconds: averageSeconds(supplierDurations),
    supplierWaiting: regs.filter((registration) =>
      ["BORRADOR", "SOLICITUD_CAMBIOS"].includes(registration.status)
    ).length,
    purchasingAverageSeconds: averageSeconds(purchasingDurations),
    purchasingWaiting: regs.filter((registration) =>
      ["PENDIENTE", "EN_REVISION"].includes(registration.status)
    ).length,
    departmentAverageSeconds: averageSeconds(departmentDurations),
    departmentWaiting: departmentRows.filter(
      (review) => !["COMPLETED", "CANCELLED"].includes(review.status)
    ).length,
  };

  const recent = regs.slice(0, 8).map((r) => ({
    id: r.id,
    name: r.commercial_name || r.company_name || "—",
    reference: r.reference_no ?? "",
    submitted: r.submitted_at ?? r.created_at,
    status: r.status,
    risk: r.risk_level,
  }));

  const stats: StatPoint[] = [
    { key: "stats.total", value: total },
    { key: "stats.pending", value: byStatus.PENDIENTE ?? 0 },
    { key: "stats.drafts", value: byStatus.BORRADOR ?? 0 },
    { key: "stats.docs", value: docsCount ?? 0 },
    { key: "stats.thisMonth", value: thisMonth },
  ];

  return (
    <Dashboard
      filters={filters}
      invalidDateRange={invalidDateRange}
      stats={stats}
      byStatus={Object.entries(byStatus).map(([k, v]) => ({
        key: k as RegistrationStatus,
        value: v,
      }))}
      byRisk={Object.entries(byRisk).map(([k, v]) => ({
        key: k as RiskLevel,
        value: v,
      }))}
      byCountry={Object.entries(byCountry).sort((a, b) => b[1] - a[1])}
      byType={Object.entries(byType).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))}
      monthly={monthly}
      monthlyTimeline={monthlyTimeline}
      processTimings={processTimings}
      complianceStats={complianceStats}
      recent={recent}
      allLink={
        <Link
          href="/admin/suppliers"
          className="text-[12.5px] font-semibold text-navy-700 hover:text-navy-900 hover:underline"
        >
          Ver todos
        </Link>
      }
      emptyLink={
        <Link href="/admin/invitations" className="text-navy-700 font-semibold underline">
          Invitaciones
        </Link>
      }
    />
  );
}

function getParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

function validDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value
    : "";
}

function countBy<T extends string>(arr: T[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of arr) out[v] = (out[v] ?? 0) + 1;
  return out;
}