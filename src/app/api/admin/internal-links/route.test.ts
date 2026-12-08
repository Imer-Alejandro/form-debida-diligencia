import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminSession: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAdminSession: mocks.getAdminSession,
}));

import { GET } from "./route";

type QueryResult = { data: unknown; error: { code?: string; message: string } | null };

function query(result: QueryResult) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    maybeSingle: async () => result,
    then: (
      resolve: (value: QueryResult) => unknown,
      reject: (reason: unknown) => unknown
    ) => Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

function supabaseWith(results: Record<string, QueryResult>) {
  return {
    from: (table: string) => query(results[table] ?? { data: [], error: null }),
  };
}

const registration = {
  id: "registration-1",
  company_name: "Supplier",
  commercial_name: null,
  tax_id: "130000000",
  reference_no: "SB-2026-0001",
  status: "APROBADO",
  performance_review_due_at: null,
};

describe("GET /api/admin/internal-links", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAdminSession.mockResolvedValue({
      supabase: supabaseWith({}),
      user: { id: "user-1", email: "admin@example.com" },
      role: "ADMIN",
    });
  });

  it("keeps loading the supplier profile when an optional history table is missing", async () => {
    mocks.getAdminSession.mockResolvedValue({
      supabase: supabaseWith({
        "supplier_registrations": { data: registration, error: null },
        "supplier_performance_reviews": {
          data: null,
          error: {
            code: "PGRST205",
            message:
              "Could not find the table 'public.supplier_performance_reviews' in the schema cache",
          },
        },
      }),
      user: { id: "user-1", email: "admin@example.com" },
      role: "ADMIN",
    });

    const response = await GET(
      new Request(
        "http://localhost/api/admin/internal-links?registrationId=registration-1"
      )
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.performanceReviews).toEqual([]);
    expect(body.registration).toMatchObject(registration);
    expect(body.warnings).toHaveLength(1);
  });

  it("returns a safe diagnostic for unexpected history-query failures", async () => {
    mocks.getAdminSession.mockResolvedValue({
      supabase: supabaseWith({
        "supplier_registrations": { data: registration, error: null },
        "supplier_incidents": {
          data: null,
          error: { code: "08006", message: "connection failure" },
        },
      }),
      user: { id: "user-1", email: "admin@example.com" },
      role: "ADMIN",
    });

    const response = await GET(
      new Request(
        "http://localhost/api/admin/internal-links?registrationId=registration-1"
      )
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "db",
      stage: "load_supplier_incidents",
      diagnosticCode: "08006",
    });
  });
});
