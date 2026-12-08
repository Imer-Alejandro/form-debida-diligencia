import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/supabase/auth";
import { hasAnyRole, SUPPLIER_MANAGEMENT_ROLES, SUPPLIER_READ_ROLES } from "@/lib/access";
import { makeToken } from "@/lib/ids";
import { internalLinkPath, normalizeInternalKind } from "@/lib/process";

type QueryError = { code?: string | null; message: string } | null;

/**
 * Optional history tables/columns may not exist yet in an installation that
 * has not applied the latest schema migration. The supplier profile must keep
 * loading in that case, while still surfacing the missing migration as a
 * non-fatal warning.
 */
function isOptionalSchemaError(error: Exclude<QueryError, null>): boolean {
  return (
    error.code === "42P01" ||
    error.code === "42703" ||
    error.code === "PGRST205" ||
    /does not exist|could not find the table|schema cache/i.test(error.message)
  );
}

function optionalRows<T>(
  table: string,
  result: { data: T[] | null; error: QueryError },
  warnings: string[]
): T[] {
  if (!result.error) return result.data ?? [];
  warnings.push(`${table}: ${result.error.message}`);
  return [];
}

export async function GET(req: Request) {
  const { supabase, user, role } = await getAdminSession();
  if (!user) return NextResponse.json({ error: "no_auth" }, { status: 401 });
  if (!hasAnyRole(role, SUPPLIER_READ_ROLES)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const registrationId = new URL(req.url).searchParams.get("registrationId");
  if (!registrationId) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const loadRegistration = async () => {
    const query = (columns: string) =>
      supabase
        .from("supplier_registrations")
        .select(columns)
        .eq("id", registrationId)
        .maybeSingle();
    const full = await query(
      "id, company_name, commercial_name, tax_id, reference_no, status, performance_review_due_at"
    );
    if (!full.error || !isOptionalSchemaError(full.error)) return full;
    // Older databases may not have the quarterly-schedule column yet.
    return query(
      "id, company_name, commercial_name, tax_id, reference_no, status"
    );
  };

  const [tokens, services, incidents, performanceReviews, registration] = await Promise.all([
    supabase
      .from("internal_access_tokens")
      .select("id, kind, area, recipient, status, token, expires_at, used_at, created_at")
      .eq("registration_id", registrationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("service_evaluations")
      .select("*")
      .eq("registration_id", registrationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("supplier_incidents")
      .select("*")
      .eq("registration_id", registrationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("supplier_performance_reviews")
      .select("*")
      .eq("registration_id", registrationId)
      .order("evaluated_at", { ascending: false })
      .order("created_at", { ascending: false }),
    loadRegistration(),
  ]);

  const requiredError = [registration].find(
    (result) => result.error && !isOptionalSchemaError(result.error)
  )?.error;
  if (requiredError) {
    console.error("Could not load supplier performance history:", requiredError.message);
    return NextResponse.json(
      {
        error: "db",
        stage: "load_registration",
        diagnosticCode: requiredError.code ?? null,
      },
      { status: 500 }
    );
  }
  if (!registration.data) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const warnings: string[] = [];
  const historyResults = [
    ["internal_access_tokens", tokens],
    ["service_evaluations", services],
    ["supplier_incidents", incidents],
    ["supplier_performance_reviews", performanceReviews],
  ] as const;
  const fatalHistoryResult = historyResults.find(
    ([, result]) => result.error && !isOptionalSchemaError(result.error)
  );
  if (fatalHistoryResult?.[1].error) {
    const [table, result] = fatalHistoryResult;
    console.error("Could not load supplier performance history:", result.error.message);
    return NextResponse.json(
      {
        error: "db",
        stage: `load_${table}`,
        diagnosticCode: result.error.code ?? null,
      },
      { status: 500 }
    );
  }

  const registrationData = registration.data as unknown as Record<string, unknown>;
  return NextResponse.json({
    tokens: optionalRows("internal_access_tokens", tokens, warnings),
    serviceEvaluations: optionalRows("service_evaluations", services, warnings),
    incidents: optionalRows("supplier_incidents", incidents, warnings),
    performanceReviews: optionalRows(
      "supplier_performance_reviews",
      performanceReviews,
      warnings
    ),
    registration: {
      ...registrationData,
      performance_review_due_at: registrationData.performance_review_due_at ?? null,
    },
    ...(warnings.length ? { warnings } : {}),
  });
}

export async function POST(req: Request) {
  const { supabase, user, role } = await getAdminSession();
  if (!user) return NextResponse.json({ error: "no_auth" }, { status: 401 });
  if (!hasAnyRole(role, SUPPLIER_MANAGEMENT_ROLES)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    registrationId?: string;
    kind?: string;
    area?: string;
    recipient?: string;
    expiresInDays?: number;
  } | null;

  const kind = normalizeInternalKind(body?.kind);
  if (!body?.registrationId || !kind) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const days =
    typeof body.expiresInDays === "number" && body.expiresInDays > 0
      ? Math.min(Math.floor(body.expiresInDays), 365)
      : 30;
  const token = makeToken();
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from("internal_access_tokens")
    .insert({
      registration_id: body.registrationId,
      kind,
      area: body.area?.trim() || null,
      recipient: body.recipient?.trim() || null,
      token,
      expires_at: expiresAt,
      created_by: user.id,
    })
    .select("id, token")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "db", message: error?.message }, { status: 500 });
  }

  await supabase.from("activity_log").insert({
    actor: user.email ?? "",
    action: "INTERNAL_LINK_CREATED",
    subject_type: "registration",
    subject_id: body.registrationId,
    detail: { kind, area: body.area ?? null },
  });

  return NextResponse.json({
    ok: true,
    id: data.id,
    token: data.token,
    path: internalLinkPath(data.token),
    expiresAt,
  });
}
