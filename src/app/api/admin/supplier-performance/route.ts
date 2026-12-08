import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/supabase/auth";
import { hasAnyRole, SUPPLIER_MANAGEMENT_ROLES } from "@/lib/access";
import { isRegistrationApproved } from "@/lib/types";
import {
  addThreeMonths,
  canRecordQuarterlyReview,
  todayInSantoDomingo,
  validateFirstServiceReview,
  validateQuarterlyReview,
} from "@/lib/supplier-performance";

type ReviewType = "FIRST_SERVICE" | "QUARTERLY" | "ACTIVATE_RECURRENT";

export async function POST(req: Request) {
  const { supabase, user, role } = await getAdminSession();
  if (!user) return NextResponse.json({ error: "no_auth" }, { status: 401 });
  if (!hasAnyRole(role, SUPPLIER_MANAGEMENT_ROLES)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    registrationId?: string;
    reviewType?: string;
    data?: unknown;
  } | null;
  if (
    !body?.registrationId ||
    !["FIRST_SERVICE", "QUARTERLY", "ACTIVATE_RECURRENT"].includes(body.reviewType ?? "") ||
    (body.reviewType !== "ACTIVATE_RECURRENT" &&
      (!body.data || typeof body.data !== "object"))
  ) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const { data: registration, error: registrationError } = await supabase
    .from("supplier_registrations")
    .select("id, status, performance_review_due_at")
    .eq("id", body.registrationId)
    .maybeSingle();
  if (registrationError) {
    console.error("Could not verify supplier before performance review:", registrationError.message);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  if (!registration) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!isRegistrationApproved(registration.status)) {
    return NextResponse.json({ error: "supplier_not_approved" }, { status: 409 });
  }

  if (body.reviewType === "ACTIVATE_RECURRENT") {
    const dueAt = addThreeMonths(todayInSantoDomingo());
    if (!dueAt) return NextResponse.json({ error: "invalid_date" }, { status: 500 });
    const { error: updateError } = await supabase
      .from("supplier_registrations")
      .update({ performance_review_due_at: dueAt })
      .eq("id", body.registrationId);
    if (updateError) {
      console.error("Could not activate supplier quarterly schedule:", updateError.message);
      return NextResponse.json({ error: "db" }, { status: 500 });
    }
    const { error: activityError } = await supabase.from("activity_log").insert({
      actor: user.email ?? "",
      action: "SUPPLIER_QUARTERLY_SCHEDULE_ACTIVATED",
      subject_type: "registration",
      subject_id: body.registrationId,
      detail: { next_review_due_at: dueAt },
    });
    if (activityError) {
      console.error("Could not log supplier quarterly schedule activation:", activityError.message);
    }
    return NextResponse.json({ ok: true, dueAt });
  }

  const reviewType = body.reviewType as ReviewType;
  const validation =
    reviewType === "FIRST_SERVICE"
      ? validateFirstServiceReview(body.data)
      : validateQuarterlyReview(body.data);
  if (!validation.ok || !validation.normalized) {
    return NextResponse.json(
      { error: "validation", errors: validation.errors },
      { status: 422 }
    );
  }

  if (reviewType === "QUARTERLY" && !registration.performance_review_due_at) {
    // After the first purchase the supplier can keep being evaluated by
    // service point; the automatic recurring schedule is optional.
    const { data: firstReview, error: firstReviewError } = await supabase
      .from("supplier_performance_reviews")
      .select("id")
      .eq("registration_id", body.registrationId)
      .eq("review_type", "FIRST_SERVICE")
      .limit(1);
    if (firstReviewError) {
      console.error(
        "Could not check first-service history before quarterly review:",
        firstReviewError.message
      );
      return NextResponse.json({ error: "db" }, { status: 500 });
    }
    if (!canRecordQuarterlyReview(false, Boolean(firstReview?.length))) {
      return NextResponse.json({ error: "supplier_not_recurrent" }, { status: 409 });
    }
  }

  if (reviewType === "FIRST_SERVICE") {
    const { data: existing, error: existingError } = await supabase
      .from("supplier_performance_reviews")
      .select("id")
      .eq("registration_id", body.registrationId)
      .eq("review_type", "FIRST_SERVICE")
      .limit(1);
    if (existingError) {
      console.error("Could not check first-service review history:", existingError.message);
      return NextResponse.json({ error: "db" }, { status: 500 });
    }
    if (existing?.length) {
      return NextResponse.json({ error: "first_service_already_recorded" }, { status: 409 });
    }
  }

  const values = validation.normalized;
  const firstService = reviewType === "FIRST_SERVICE";
  const { data: review, error: insertError } = await supabase
    .from("supplier_performance_reviews")
    .insert({
      registration_id: body.registrationId,
      review_type: reviewType,
      area: firstService ? String(values.area) : null,
      product_service: firstService
        ? String(values.productService)
        : String(values.productsServices),
      purchase_order_no: firstService ? String(values.purchaseOrderNo) : null,
      service_date: firstService ? String(values.serviceDate) : null,
      amount: firstService ? Number(values.amount) : null,
      period_start: firstService ? null : String(values.periodStart),
      period_end: firstService ? null : String(values.periodEnd),
      order_count: firstService ? null : Number(values.orderCount),
      total_amount: firstService ? null : Number(values.totalAmount),
      areas: firstService ? [] : (values.areas as string[]),
      weighted_score: firstService ? null : Number(values.weightedScore),
      classification: firstService ? null : String(values.classification),
      decision: String(
        firstService ? values.finalRecommendation : values.decision
      ),
      evaluated_by: String(values.evaluatedBy),
      reviewed_by: String(values.reviewedBy),
      evaluated_at: String(values.evaluationDate),
      payload: values,
      created_by: user.id,
    })
    .select("id, review_type, decision, weighted_score, classification, evaluated_at, next_review_due_at")
    .maybeSingle();

  if (insertError || !review) {
    if (insertError?.code === "23505" && reviewType === "FIRST_SERVICE") {
      return NextResponse.json(
        { error: "first_service_already_recorded" },
        { status: 409 }
      );
    }
    console.error("Could not save supplier performance review:", insertError?.message);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }

  const { error: activityError } = await supabase.from("activity_log").insert({
    actor: user.email ?? "",
    action: reviewType === "FIRST_SERVICE" ? "FIRST_SERVICE_REVIEW" : "QUARTERLY_SUPPLIER_REVIEW",
    subject_type: "registration",
    subject_id: body.registrationId,
    detail: {
      review_id: review.id,
      decision: review.decision,
      weighted_score: review.weighted_score,
      classification: review.classification,
    },
  });
  if (activityError) {
    console.error("Could not log supplier performance review:", activityError.message);
  }

  return NextResponse.json({ ok: true, review }, { status: 201 });
}
