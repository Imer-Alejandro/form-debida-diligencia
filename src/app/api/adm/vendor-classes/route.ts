import { NextRequest } from "next/server";
import { createPublicClient } from "@/lib/supabase/server";
import { fetchAdmVendorClasses, readAdmConfig } from "@/lib/adm";

export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token");
  if (!token) return Response.json({ error: "bad_request" }, { status: 400 });

  const supabase = createPublicClient();
  const { data: invitation, error: invitationError } = await supabase
    .rpc("get_invitation_for_token", { p_token: token })
    .maybeSingle();
  if (invitationError) {
    console.error("Could not validate supplier invitation for ADM categories:", invitationError.message);
    return Response.json({ error: "server_error" }, { status: 500 });
  }
  if (!invitation) return Response.json({ error: "invalid_token" }, { status: 403 });

  const config = readAdmConfig();
  if (!config) return Response.json({ error: "adm_not_configured" }, { status: 503 });

  try {
    const vendorClasses = await fetchAdmVendorClasses(config);
    return Response.json({ vendorClasses }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load ADM vendor categories:", error);
    return Response.json({ error: "adm_error" }, { status: 502 });
  }
}
