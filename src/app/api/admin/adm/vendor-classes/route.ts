import { NextResponse } from "next/server";
import {
  hasAnyRole,
  SUPPLIER_MANAGEMENT_ROLES,
  type AppRole,
} from "@/lib/access";
import { fetchAdmVendorClasses, readAdmConfig } from "@/lib/adm";
import { getAdminSession } from "@/lib/supabase/auth";
import { getAdminApi } from "@/lib/supabase/admin";
import type { SupplierData } from "@/lib/types";

const CATEGORY_EDIT_ROLES = [
  ...SUPPLIER_MANAGEMENT_ROLES,
  "MANAGEMENT",
] as const satisfies readonly AppRole[];

const REGISTRATION_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

async function authorize() {
  const { user, role } = await getAdminSession();
  if (!user) {
    return { response: NextResponse.json({ error: "no_auth" }, { status: 401 }) };
  }
  if (!hasAnyRole(role, CATEGORY_EDIT_ROLES)) {
    return { response: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  return { user, role };
}

async function loadVendorClasses() {
  const config = readAdmConfig();
  if (!config) return { response: NextResponse.json({ error: "adm_not_configured" }, { status: 503 }) };

  try {
    return { vendorClasses: await fetchAdmVendorClasses(config) };
  } catch (error) {
    console.error("Could not load ADM vendor categories for staff:", error);
    const statusMatch =
      error instanceof Error
        ? /^adm_vendor_classes_(\d{3})$/.exec(error.message)
        : null;
    return {
      response: NextResponse.json(
        {
          error: "adm_error",
          ...(statusMatch ? { admStatus: Number(statusMatch[1]) } : {}),
        },
        { status: 502 }
      ),
    };
  }
}

export async function GET() {
  const access = await authorize();
  if (access.response) return access.response;

  const result = await loadVendorClasses();
  if (result.response) return result.response;

  return NextResponse.json(
    { vendorClasses: result.vendorClasses },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const access = await authorize();
  if (access.response) return access.response;

  const body = (await req.json().catch(() => null)) as {
    registrationId?: string;
    vendorClassId?: string;
  } | null;
  if (
    !body ||
    !body.registrationId ||
    !REGISTRATION_ID.test(body.registrationId) ||
    !body.vendorClassId?.trim()
  ) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const classResult = await loadVendorClasses();
  if (classResult.response) return classResult.response;
  const selectedClass = classResult.vendorClasses.find(
    (vendorClass) => vendorClass.id === body.vendorClassId
  );
  if (!selectedClass) {
    return NextResponse.json({ error: "invalid_vendor_class" }, { status: 422 });
  }

  try {
    const admin = getAdminApi();
    const { data: registration, error: registrationError } = await admin
      .from("supplier_registrations")
      .select("id, data")
      .eq("id", body.registrationId)
      .maybeSingle();
    if (registrationError) {
      console.error("Could not load registration to update its ADM category:", registrationError.message);
      return NextResponse.json({ error: "db" }, { status: 500 });
    }
    if (!registration) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const supplierData = registration.data as SupplierData | null;
    if (!supplierData || typeof supplierData !== "object" || !supplierData.section1) {
      console.error("Registration is missing supplier section 1 for ADM category update:", body.registrationId);
      return NextResponse.json({ error: "invalid_registration_data" }, { status: 409 });
    }
    const updatedSupplierData: SupplierData = {
      ...supplierData,
      section1: {
        ...supplierData.section1,
        vendorClassId: selectedClass.id,
        vendorClassName: selectedClass.name,
      },
    };
    const { data: updatedRegistration, error: updateError } = await admin
      .from("supplier_registrations")
      .update({ data: updatedSupplierData })
      .eq("id", body.registrationId)
      .select("id")
      .maybeSingle();
    if (updateError) {
      console.error("Could not save supplier ADM category:", updateError.message);
      return NextResponse.json({ error: "db" }, { status: 500 });
    }
    if (!updatedRegistration) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    const { error: activityError } = await admin.from("activity_log").insert({
      actor: access.user.email ?? "",
      action: "SUPPLIER_CATEGORY_UPDATED",
      subject_type: "registration",
      subject_id: body.registrationId,
      detail: {
        vendor_class_id: selectedClass.id,
        vendor_class_name: selectedClass.name,
      },
    });
    if (activityError) {
      console.error("Could not log supplier ADM category update:", activityError.message);
    }

    return NextResponse.json({
      ok: true,
      vendorClass: selectedClass,
    });
  } catch (error) {
    console.error(
      "Could not update supplier ADM category:",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
}
