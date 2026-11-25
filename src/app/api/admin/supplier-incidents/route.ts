import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/supabase/auth";
import { hasAnyRole, SUPPLIER_MANAGEMENT_ROLES } from "@/lib/access";
import { validateIncidentReport } from "@/lib/supplier-performance";

export async function POST(req: Request) {
  const { supabase, user, role } = await getAdminSession();
  if (!user) return NextResponse.json({ error: "no_auth" }, { status: 401 });
  if (!hasAnyRole(role, SUPPLIER_MANAGEMENT_ROLES)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    registrationId?: string;
    incident?: unknown;
  } | null;
  if (!body?.registrationId || !body.incident || typeof body.incident !== "object") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const validation = validateIncidentReport(body.incident);
  if (!validation.ok || !validation.normalized) {
    return NextResponse.json(
      { error: "validation", errors: validation.errors },
      { status: 422 }
    );
  }

  const { data: registration, error: registrationError } = await supabase
    .from("supplier_registrations")
    .select("id, company_name")
    .eq("id", body.registrationId)
    .maybeSingle();
  if (registrationError) {
    console.error("Could not verify supplier before incident report:", registrationError.message);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  if (!registration) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const incident = validation.normalized;
  const { data: saved, error: insertError } = await supabase
    .from("supplier_incidents")
    .insert({
      registration_id: body.registrationId,
      area: incident.area,
      incident_date: incident.incidentDate,
      report_date: incident.reportDate,
      related_order: incident.relatedOrder,
      product_service: incident.productService,
      kind: incident.kind,
      description: incident.description,
      agreed_condition: incident.agreedCondition,
      identified_breach: incident.identifiedBreach,
      evidence_types: incident.evidenceTypes,
      evidence_other: incident.evidenceOther,
      impact_level: incident.impactLevel,
      consequences: incident.consequences,
      consequence_other: incident.consequenceOther,
      estimated_impact: incident.estimatedImpact,
      estimated_impact_currency: incident.estimatedImpactCurrency,
      impact: incident.impactLevel,
      severity: incident.severity,
      supplier_notified: incident.supplierNotified,
      supplier_notified_at: incident.supplierNotifiedAt,
      supplier_response: incident.supplierResponse,
      responsibility_status: incident.responsibilityStatus,
      corrective_action: incident.correctiveAction,
      commitment_date: incident.commitmentDate,
      solution_status: incident.solutionStatus,
      internal_decision: incident.internalDecision,
      follow_up_responsible: incident.followUpResponsible,
      follow_up_due: incident.followUpDue,
      closed_date: incident.closedDate,
      closing_comments: incident.closingComments,
      status: incident.status,
      recommended_action: incident.recommendedAction,
      resolved_at: incident.closedDate
        ? `${incident.closedDate}T00:00:00.000Z`
        : null,
      reported_by: incident.reportedBy,
      contact: user.email ?? null,
    })
    .select("id, status, severity, impact_level, created_at")
    .maybeSingle();
  if (insertError || !saved) {
    console.error("Could not save supplier incident:", insertError?.message);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }

  const { error: activityError } = await supabase.from("activity_log").insert({
    actor: user.email ?? incident.reportedBy,
    action: "SUPPLIER_INCIDENT_REPORTED",
    subject_type: "registration",
    subject_id: body.registrationId,
    detail: {
      incident_id: saved.id,
      severity: saved.severity,
      impact_level: saved.impact_level,
      decision: incident.internalDecision,
    },
  });
  if (activityError) {
    console.error("Could not log supplier incident:", activityError.message);
  }

  return NextResponse.json({ ok: true, incident: saved }, { status: 201 });
}
