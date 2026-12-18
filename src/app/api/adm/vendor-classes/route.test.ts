import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  fetchAdmVendorClasses: vi.fn(),
  readAdmConfig: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createPublicClient: () => ({ rpc: mocks.rpc }),
}));

vi.mock("@/lib/adm", () => ({
  fetchAdmVendorClasses: mocks.fetchAdmVendorClasses,
  readAdmConfig: mocks.readAdmConfig,
}));

import { GET } from "./route";

function request(token = "valid-token") {
  return new NextRequest(
    `http://localhost/api/adm/vendor-classes?token=${encodeURIComponent(token)}`
  );
}

describe("GET /api/adm/vendor-classes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockReturnValue({
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id: "invitation-1" },
        error: null,
      }),
    });
    mocks.readAdmConfig.mockReturnValue({ baseUrl: "https://adm.example" });
    mocks.fetchAdmVendorClasses.mockResolvedValue([
      { id: "class-1", name: "Servicios profesionales" },
    ]);
  });

  it("loads the ADM category catalog only for a valid invitation token", async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      vendorClasses: [{ id: "class-1", name: "Servicios profesionales" }],
    });
    expect(mocks.rpc).toHaveBeenCalledWith("get_invitation_for_token", {
      p_token: "valid-token",
    });
    expect(mocks.fetchAdmVendorClasses).toHaveBeenCalledTimes(1);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("does not call ADM for an invalid invitation", async () => {
    mocks.rpc.mockReturnValue({
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    });

    const response = await GET(request());

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "invalid_token" });
    expect(mocks.fetchAdmVendorClasses).not.toHaveBeenCalled();
  });

  it("reports missing ADM configuration instead of returning an empty catalog", async () => {
    mocks.readAdmConfig.mockReturnValue(null);

    const response = await GET(request());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "adm_not_configured" });
    expect(mocks.fetchAdmVendorClasses).not.toHaveBeenCalled();
  });
});
