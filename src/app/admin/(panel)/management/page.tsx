import { redirect } from "next/navigation";
import { ManagementControl } from "@/components/admin/ManagementControl";
import { canAccessManagementControl } from "@/lib/access";
import { withLiveDepartmentSla } from "@/lib/department-review-data";
import { averageSeconds, elapsedSeconds } from "@/lib/process-timing";
import { getAdminSession } from "@/lib/supabase/auth";
import { requiredDocumentRefs, type RegistrationStatus, type RiskLevel } from "@/lib/types";
import { getServerDict } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

function isOptionalSchemaError(error: { code?: string; message: string } | null) {
  return Boolean(
    error &&
      (["42P01", "42703", "PGRST205"].includes(error.code ?? "") ||
        /does not exist|could not find the table|schema cache/i.test(error.message))
  );
}

interface ManagementRegistrationRow {
  id: string;
  reference_no: string | null;
  company_name: string | null;
  commercial_name: string | null;
  provider_type: string | null;
  status: RegistrationStatus;
  risk_level: RiskLevel;
  country: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  invitation_token: string | null;
  supplier_section: {
    providerType?: string;
    nationality?: string;
    isContractor?: string;
  } | null;
}

interface ManagementReviewRow {
  id: string;
  registration_id: string;
  department: string;
  status: string;
  requested_at: string;
  received_at: string | null;
  due_at: string | null;
  remaining_sla_seconds: number | null;
  responded_at: string | null;
  response_status: string | null;
  review_departments:
    | { name: string; sla_business_days: number }
    | null;
}

export default async function ManagementControlPage() {
  const { supabase, user, role } = await getAdminSession();
  if (!user) redirect("/admin/login");
  if (!canAccessManagementControl(role)) redirect("/admin");

  const { data: registrationRows, error: registrationsError } = await supabase
    .from("supplier_registrations")
    .select(
      "id, reference_no, company_name, commercial_name, provider_type, status, risk_level, country, created_at, updated_at, submitted_at, invitation_token, supplier_section:data->section1"
    )
    .order("updated_at", { ascending: false })
    .limit(500);
  if (registrationsError) {
    console.error("Could not load management supplier portfolio:", registrationsError.message);
    return <LoadError source="supplier_registrations" code={registrationsError.code} />;
  }

  const registrations = (registrationRows ?? []) as unknown as ManagementRegistrationRow[];
  const registrationIds = registrations.map((registration) => registration.id);
  const invitationTokens = [
    ...new Set(registrations.map((registration) => registration.invitation_token).filter(Boolean)),
  ] as string[];

  const [
    documentsResult,
    reviewsResult,
    firstServicesResult,
    invitationsResult,
    evaluationsResult,
  ] = await Promise.all([
    registrationIds.length
      ? supabase
          .from("registration_documents")
          .select("registration_id, ref")
          .in("registration_id", registrationIds)
      : Promise.resolve({ data: [], error: null }),
    registrationIds.length
      ? supabase
          .from("department_reviews")
          .select(
            "id, registration_id, department, status, requested_at, received_at, due_at, remaining_sla_seconds, responded_at, response_status, review_departments!inner(name, sla_business_days)"
          )
          .eq("required", true)
          .in("registration_id", registrationIds)
          .order("requested_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    registrationIds.length
      ? supabase
          .from("supplier_performance_reviews")
          .select("registration_id, service_date, product_service, purchase_order_no, evaluated_by")
          .eq("review_type", "FIRST_SERVICE")
          .in("registration_id", registrationIds)
      : Promise.resolve({ data: [], error: null }),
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
  ]);
  const firstServiceUnavailable = isOptionalSchemaError(firstServicesResult.error);
  if (firstServiceUnavailable) {
    console.warn(
      "First-service history is unavailable because its database schema is missing:",
      firstServicesResult.error?.message
    );
  }
  const loadFailure = [
    { source: "registration_documents", error: documentsResult.error },
    { source: "department_reviews", error: reviewsResult.error },
    {
      source: "supplier_performance_reviews",
      error: firstServiceUnavailable ? null : firstServicesResult.error,
    },
    { source: "invitations", error: invitationsResult.error },
    { source: "supplier_evaluations", error: evaluationsResult.error },
  ].find((result) => result.error);
  if (loadFailure?.error) {
    console.error(
      `Could not load management process details from ${loadFailure.source}:`,
      loadFailure.error.message
    );
    return (
      <LoadError
        source={loadFailure.source}
        code={loadFailure.error.code}
      />
    );
  }

  const reviewIds = (reviewsResult.data ?? []).map((review) => review.id);
  const { data: commentRows, error: commentsError } = reviewIds.length
    ? await supabase
        .from("department_review_events")
        .select("id, review_id, notes, created_at")
        .eq("action", "MANAGEMENT_COMMENT")
        .in("review_id", reviewIds)
        .order("created_at", { ascending: true })
    : { data: [], error: null };
  if (commentsError) {
    console.error("Could not load management review comments:", commentsError.message);
    return (
      <LoadError
        source="department_review_events"
        code={commentsError.code}
      />
    );
  }

  const rawReviews = (reviewsResult.data ?? []).map((review) => ({
    ...review,
    review_departments: Array.isArray(review.review_departments)
      ? review.review_departments[0] ?? null
      : review.review_departments,
  })) as unknown as ManagementReviewRow[];
  const liveReviews = await withLiveDepartmentSla(
    supabase,
    rawReviews
  );

  const documentsByRegistration = new Map<string, Set<string>>();
  for (const document of documentsResult.data ?? []) {
    const refs = documentsByRegistration.get(document.registration_id) ?? new Set<string>();
    refs.add(document.ref);
    documentsByRegistration.set(document.registration_id, refs);
  }
  const invitationStarts = new Map(
    (invitationsResult.data ?? []).map((invitation) => [invitation.token, invitation.created_at])
  );
  const commentsByReview = new Map<
    string,
    { id: number; notes: string | null; created_at: string }[]
  >();
  for (const comment of commentRows ?? []) {
    const comments = commentsByReview.get(comment.review_id) ?? [];
    comments.push(comment);
    commentsByReview.set(comment.review_id, comments);
  }
  const firstServiceByRegistration = new Map(
    (firstServicesResult.data ?? []).map((service) => [service.registration_id, service])
  );
  const finalOutcomes = new Set(["APROBADO", "APROBADO_CONDICIONES", "RECHAZADO"]);
  const finalEvaluationTimes = new Map<string, string>();
  for (const evaluation of evaluationsResult.data ?? []) {
    const registration = registrations.find(
      (item) => item.id === evaluation.registration_id
    );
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

  const reviewsByRegistration = new Map<string, typeof liveReviews>();
  for (const review of liveReviews) {
    const reviews = reviewsByRegistration.get(review.registration_id) ?? [];
    reviews.push(review);
    reviewsByRegistration.set(review.registration_id, reviews);
  }

  const suppliers = registrations.map((registration) => {
    const requiredRefs = requiredDocumentRefs({
      providerType: registration.supplier_section?.providerType ?? "",
      nationality: registration.supplier_section?.nationality ?? "",
      isContractor: registration.supplier_section?.isContractor ?? "",
    });
    const uploadedRefs = documentsByRegistration.get(registration.id) ?? new Set<string>();
    const registrationReviews = reviewsByRegistration.get(registration.id) ?? [];
    const firstService = firstServiceByRegistration.get(registration.id);

    return {
      id: registration.id,
      name:
        registration.commercial_name ||
        registration.company_name ||
        "—",
      reference: registration.reference_no,
      status: registration.status,
      risk: registration.risk_level,
      country: registration.country,
      providerType: registration.provider_type,
      invitedAt: registration.invitation_token
        ? invitationStarts.get(registration.invitation_token) ?? null
        : null,
      submittedAt: registration.submitted_at,
      updatedAt: registration.updated_at,
      uploadedDocuments: requiredRefs.filter((ref) => uploadedRefs.has(ref)).length,
      requiredDocuments: requiredRefs.length,
      firstService: firstService
        ? {
            serviceDate: firstService.service_date,
            description: firstService.product_service,
            purchaseOrder: firstService.purchase_order_no,
            owner: firstService.evaluated_by,
          }
        : null,
      reviews: registrationReviews.map((review) => ({
        id: review.id,
        department: review.department,
        departmentName: review.review_departments?.name ?? review.department,
        status: review.status,
        requestedAt: review.requested_at,
        receivedAt: review.received_at,
        dueAt: review.due_at,
        respondedAt: review.responded_at,
        remainingSlaSeconds: review.remaining_sla_seconds,
        slaBusinessDays: review.review_departments?.sla_business_days ?? 3,
        responseStatus: review.response_status,
        comments: commentsByReview.get(review.id) ?? [],
      })),
    };
  });

  const completedReviews = liveReviews.filter((review) => review.status === "COMPLETED");
  const overdueReviews = liveReviews.filter(
    (review) =>
      review.status === "IN_REVIEW" &&
      review.remaining_sla_seconds !== null &&
      review.remaining_sla_seconds <= 0
  );
  const completedLate = completedReviews.filter(
    (review) =>
      review.due_at &&
      review.responded_at &&
      Date.parse(review.responded_at) > Date.parse(review.due_at)
  ).length;
  const completedOnTime = completedReviews.filter(
    (review) =>
      review.due_at &&
      review.responded_at &&
      Date.parse(review.responded_at) <= Date.parse(review.due_at)
  ).length;

  const supplierDurations = registrations.flatMap((registration) => {
    if (!registration.submitted_at || !registration.invitation_token) return [];
    const seconds = elapsedSeconds(
      invitationStarts.get(registration.invitation_token),
      registration.submitted_at
    );
    return seconds === null ? [] : [seconds];
  });
  const purchasingDurations = registrations.flatMap((registration) => {
    if (!registration.submitted_at) return [];
    const finishedAt = finalEvaluationTimes.get(registration.id);
    const seconds = elapsedSeconds(registration.submitted_at, finishedAt);
    return seconds === null || !finishedAt ? [] : [seconds];
  });
  const departmentDurations = completedReviews.flatMap((review) => {
    if (!review.responded_at) return [];
    const seconds = elapsedSeconds(review.received_at ?? review.requested_at, review.responded_at);
    return seconds === null ? [] : [seconds];
  });
  const managementReviewStatuses = new Set([
    "REQUESTED",
    "IN_REVIEW",
    "INFO_REQUESTED",
  ]);

  return (
    <ManagementControl
      data={{
        firstServiceUnavailable,
        suppliers,
        metrics: {
          total: suppliers.length,
          waitingForSupplier: suppliers.filter((supplier) =>
            ["BORRADOR", "SOLICITUD_CAMBIOS"].includes(supplier.status)
          ).length,
          purchasingReview: suppliers.filter((supplier) =>
            ["PENDIENTE", "EN_REVISION"].includes(supplier.status)
          ).length,
          departmentReview: suppliers.filter((supplier) =>
            supplier.reviews.some((review) => managementReviewStatuses.has(review.status))
          ).length,
          pendingApproval: suppliers.filter(
            (supplier) => supplier.status === "PENDIENTE_APROBACION"
          ).length,
          firstServicePending: suppliers.filter(
            (supplier) =>
              ["APROBADO", "APROBADO_CONDICIONES"].includes(supplier.status) &&
              !supplier.firstService
          ).length,
          overdueReviews: overdueReviews.length,
          completedLate,
          completedOnTime,
        },
        stageTimings: [
          {
            key: "supplier",
            averageSeconds: averageSeconds(supplierDurations),
            waiting: suppliers.filter((supplier) =>
              ["BORRADOR", "SOLICITUD_CAMBIOS"].includes(supplier.status)
            ).length,
          },
          {
            key: "purchasing",
            averageSeconds: averageSeconds(purchasingDurations),
            waiting: suppliers.filter((supplier) =>
              ["PENDIENTE", "EN_REVISION"].includes(supplier.status)
            ).length,
          },
          {
            key: "departments",
            averageSeconds: averageSeconds(departmentDurations),
            waiting: liveReviews.filter((review) => managementReviewStatuses.has(review.status)).length,
          },
        ],
      }}
    />
  );
}

async function LoadError({
  source,
  code,
}: {
  source: string;
  code: string;
}) {
  const dict = await getServerDict();
  return (
    <p
      role="alert"
      className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
    >
      {dict.admin.managementControl.loadFailed}{" "}
      <span className="block pt-1 text-xs">
        {dict.admin.managementControl.loadDiagnostic
          .replace("{source}", source)
          .replace("{code}", code)}
      </span>
    </p>
  );
}
