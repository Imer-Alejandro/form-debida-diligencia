import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminSession: vi.fn(),
  getAdminApi: vi.fn(),
  fetchAdmVendorClasses: vi.fn(),
  readAdmConfig: vi.fn(),
  savedData: null as unknown,
  updatePayload: null as unknown,
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAdminSession: mocks.getAdminSession,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminApi: mocks.getAdminApi,
}));

vi.mock("@/lib/adm", () => ({
  fetchAdmVendorClasses: mocks.fetchAdmVendorClasses,
  readAdmConfig: mocks.readAdmConfig,
}));

import { GET, POST } from "./route";

const registrationId = "00000000-0000-4000-8000-000000000001";

function request(body: unknown) {
  return new Request("http://localhost/api/admin/adm/vendor-classes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/admin/adm/vendor-classes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.savedData = {
      section1: { legalName: "Proveedor", vendorClassId: "old", vendorClassName: "Antigua" },
      section2: { contacts: [] },
    };
    mocks.updatePayload = null;
    mocks.readAdmConfig.mockReturnValue({ baseUrl: "https://adm.example" });
    mocks.fetchAdmVendorClasses.mockResolvedValue([
      { id: "class-1", name: "Servicios profesionales" },
    ]);
    mocks.getAdminSession.mockResolvedValue({
      user: { id: "admin-1", email: "admin@example.com" },
      role: "ADMIN",
    });

    const registrationBuilder = {
      select: vi.fn(() => registrationBuilder),
      update: vi.fn((payload: unknown) => {
        mocks.updatePayload = payload;
        return registrationBuilder;
      }),
      eq: vi.fn(() => registrationBuilder),
      maybeSingle: vi.fn(async () => ({
        data: { id: registrationId, data: mocks.savedData },
        error: null,
      })),
    };
    const admin = {
      from: vi.fn((table: string) =>
        table === "supplier_registrations"
          ? registrationBuilder
          : { insert: vi.fn().mockResolvedValue({ error: null }) }
      ),
    };
    mocks.getAdminApi.mockReturnValue(admin);
  });

  it("returns categories from ADM to authorized staff", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      vendorClasses: [{ id: "class-1", name: "Servicios profesionales" }],
    });
  });

  it("reports ADM's HTTP status without exposing upstream response content", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetchAdmVendorClasses.mockRejectedValue(
      new Error("adm_vendor_classes_503")
    );

    try {
      const response = await GET();

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toEqual({
        error: "adm_error",
        admStatus: 503,
      });
    } finally {
      log.mockRestore();
    }
  });

  it("rejects a category ID that is not in the live ADM catalog", async () => {
    const response = await POST(
      request({ registrationId, vendorClassId: "unknown-class" })
    );

    expect(response.status).toBe(422);
    expect(mocks.getAdminApi).not.toHaveBeenCalled();
  });

  it("persists the selected ADM class ID and name on the supplier registration", async () => {
    const response = await POST(
      request({ registrationId, vendorClassId: "class-1" })
    );

    expect(response.status).toBe(200);
    expect(mocks.updatePayload).toMatchObject({
      data: {
        section1: {
          legalName: "Proveedor",
          vendorClassId: "class-1",
          vendorClassName: "Servicios profesionales",
        },
      },
    });
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      vendorClass: { id: "class-1" },
    });
  });
});
