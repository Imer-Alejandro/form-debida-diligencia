import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/supabase/auth";
import { canApproveSupplierRegistration } from "@/lib/access";
import {
  isMailConfigured,
  managementReviewCommentEmail,
  parseMailRecipients,
  sendMail,
} from "@/lib/mail";

export async function POST(req: Request) {
  const { supabase, user, role } = await getAdminSession();
  if (!user) return NextResponse.json({ error: "no_auth" }, { status: 401 });
  if (!canApproveSupplierRegistration(role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    reviewId?: string;
    comment?: string;
  } | null;
  const reviewId = body?.reviewId?.trim();
  const comment = body?.comment?.trim();
  if (!reviewId || !comment || comment.length < 5 || comment.length > 2000) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const { data: review, error: reviewError } = await supabase
    .from("department_reviews")
    .select(
      "id, department, review_departments!inner(name, recipient_email), supplier_registrations!inner(company_name, reference_no)"
    )
    .eq("id", reviewId)
    .maybeSingle();
  if (reviewError) {
    console.error("Could not load department review for a management comment:", reviewError.message);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  if (!review) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { error: commentError } = await supabase.rpc(
    "add_department_review_comment",
    { p_review_id: reviewId, p_notes: comment }
  );
  if (commentError) {
    if (commentError.code === "42501") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    if (commentError.message.includes("comment_required")) {
      return NextResponse.json({ error: "bad_request" }, { status: 400 });
    }
    if (commentError.message.includes("review_not_found")) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    console.error("Could not save management review comment:", commentError.message);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }

  const department = Array.isArray(review.review_departments)
    ? review.review_departments[0]
    : review.review_departments;
  const registration = Array.isArray(review.supplier_registrations)
    ? review.supplier_registrations[0]
    : review.supplier_registrations;
  const recipients = parseMailRecipients(department?.recipient_email);
  let notification: "sent" | "failed" | "skipped" = "skipped";
  if (isMailConfigured() && recipients.length > 0) {
    const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
    const email = managementReviewCommentEmail({
      company: registration?.company_name ?? "Proveedor",
      reference: registration?.reference_no ?? null,
      department: department?.name ?? review.department,
      comment,
      manager: user.email ?? "",
      link: `${base}/admin/reviews/${reviewId}`,
    });
    try {
      await Promise.all(
        recipients.map((recipient) => sendMail({ ...email, to: recipient }))
      );
      notification = "sent";
    } catch (error) {
      notification = "failed";
      console.error(
        "Management comment was saved but the department notification failed:",
        error instanceof Error ? error.message : error
      );
    }
  }

  return NextResponse.json({ ok: true, notification });
}
