import { describe, expect, it } from "vitest";
import { documentCatalog, emptyData } from "@/lib/types";
import { normalizeSupplierData } from "@/lib/supplier-form-format";
import { validateSupplierData } from "./supplier-validation";

function completedData() {
  const data = emptyData();
  data.section1 = {
    ...data.section1,
    providerType: "juridica",
    isContractor: "no",
    legalName: "Proveedor SRL",
    commercialName: "Proveedor",
    taxId: "131234567",
    registryNo: "12345",
    registryExpiry: "2027-01-01",
    exporterCode: "N/A",
    nationality: "DO",
    foundedDate: "2020-01-01",
    legalAddress: "Calle 1",
    provinceCountry: "Santo Domingo",
    phoneEmail: "8095550101 / info@example.com",
    website: "https://example.com",
    mainEconomicActivity: "Servicios",
    goodsServices: "Consultoría",
    vendorClassId: "vendor-class-id",
    vendorClassName: "Servicios profesionales",
  };
  data.section2.contacts = [
    { role: "comercial", name: "Ana", position: "Gerente", phone: "8095550102", email: "ana@example.com" },
  ];
  data.section3 = {
    ...data.section3,
    legalRepName: "Ana",
    legalRepId: "00112345678",
    shareholders: "Ana",
    pep: "no",
    relatedToSbc: "no",
    relatedCompanies: "No aplica",
  };
  data.section4.taxReceipts = ["ncf"];
  data.section4.taxCondition = "aldia";
  data.section4.tss = ["na"];
  data.section4.withholdings = "No aplica";
  data.section4.specialRegime = ["na"];
  data.section5 = {
    ...data.section5,
    bank: "Banco",
    accountHolder: "Proveedor SRL",
    accountHolderId: "131234567",
    accountType: ["corriente"],
    currency: "DOP",
    accountNumber: "123456",
    swift: "",
    paymentTerms: ["contado"],
    offersCredit: "no",
  };
  data.section6 = {
    ...data.section6,
    yearsExperience: "5",
    coverage: ["nacional"],
    supplyCapacity: "Media",
    avgDeliveryTime: "Semanal",
    warrantyPolicy: "Según contrato",
    brands: "N/A",
  };
  data.section7.references = [
    { client: "Cliente 1", contact: "Luis", phoneEmail: "8095550103", product: "Servicios" },
    { client: "Cliente 2", contact: "Marta", phoneEmail: "8095550104", product: "Servicios" },
  ];
  data.section8.compliance = data.section8.compliance.map((row) => ({ ...row, answer: "no" as const }));
  const uploadedRefs = new Set(["A", "B", "C", "D", "E", "F", "G", "I", "J", "K"]);
  data.section9.documents = documentCatalog.map(({ ref }) => ({
    ref,
    checked: uploadedRefs.has(ref),
    note: "No aplica",
  }));
  data.section10.authorizations = ["0", "1", "2", "3"];
  data.section11 = {
    ...data.section11,
    signerName: "Ana",
    signerRole: "Gerente",
    signedDate: "2026-01-01",
    signatureDataUrl: "data:image/png;base64,abc",
    signatureConsent: true,
  };
  return data;
}

describe("validateSupplierData", () => {
  it("accepts a complete legal-entity profile with two references", () => {
    expect(validateSupplierData(completedData())).toEqual([]);
  });

  it("requires a real ADM supplier category", () => {
    const data = completedData();
    data.section1.vendorClassId = "";
    expect(validateSupplierData(data)).toContainEqual({
      path: "section1.vendorClassId",
      code: "required",
    });
  });

  it("requires the commercial registry only for legal entities and at least two complete references", () => {
    const data = completedData();
    data.section1.registryNo = "";
    data.section7.references = data.section7.references.slice(0, 1);

    const issues = validateSupplierData(data);
    expect(issues).toContainEqual({ path: "section1.registryNo", code: "required" });
    expect(issues).toContainEqual({ path: "section7.references", code: "minimum_references" });

    data.section1.providerType = "fisica";
    expect(validateSupplierData(data)).not.toContainEqual({
      path: "section1.registryNo",
      code: "required",
    });
  });

  it("requires an export code or N/A, and requires expiry for an actual code", () => {
    const data = completedData();
    data.section1.exporterCode = "";
    expect(validateSupplierData(data)).toContainEqual({
      path: "section1.exporterCode",
      code: "required",
    });

    data.section1.exporterCode = "N/A";
    expect(validateSupplierData(data)).not.toContainEqual({
      path: "section1.exporterCode",
      code: "required",
    });

    data.section1.exporterCode = "EXP-123";
    expect(validateSupplierData(data)).toContainEqual({
      path: "section1.exporterCodeExpiry",
      code: "required",
    });
    data.section1.exporterCode = "";
    expect(validateSupplierData(data)).not.toContainEqual({
      path: "section1.exporterCodeExpiry",
      code: "required",
    });
  });

  it("allows a bank account held by a person or entity other than the supplier", () => {
    const data = completedData();
    data.section5.accountHolder = "Ana Perez";
    data.section5.accountHolderId = "00112345678";
    expect(validateSupplierData(data)).toEqual([]);
  });

  it("does not require a SWIFT, ABA, or IBAN code", () => {
    const data = completedData();
    data.section5.swift = "";
    expect(validateSupplierData(data)).toEqual([]);
  });

  it("allows the website and brand fields to be left blank", () => {
    const data = completedData();
    data.section1.website = "";
    data.section6.brands = "";

    expect(validateSupplierData(data)).toEqual([]);
  });

  it("rejects duplicate contacts and references despite case or punctuation differences", () => {
    const data = completedData();
    data.section2.contacts.push({
      role: "comercial",
      name: "Otra persona",
      position: "Vendedor",
      phone: "8095550199",
      email: "ANA@example.com",
    });
    data.section7.references[1].client = " cliente-1 ";

    expect(validateSupplierData(data)).toEqual(
      expect.arrayContaining([
        { path: "section2.contacts.1", code: "duplicate_contact" },
        { path: "section7.references.1.client", code: "duplicate_reference" },
      ])
    );
  });

  it("requires withholding information and a special regime choice but allows blank document notes", () => {
    const data = completedData();
    data.section4.withholdings = "";
    data.section4.specialRegime = [];
    data.section9.documents.forEach((document) => {
      document.note = "";
    });

    const issues = validateSupplierData(data);
    expect(issues).toContainEqual({ path: "section4.withholdings", code: "required" });
    expect(issues).toContainEqual({ path: "section4.specialRegime", code: "required" });
    expect(
      issues.some(
        (issue) =>
          issue.path.startsWith("section9.documents.") && issue.path.endsWith(".note")
      )
    ).toBe(false);

    data.section4.withholdings = "N/A";
    data.section4.specialRegime = ["na", "otro"];
    expect(validateSupplierData(data)).toContainEqual({
      path: "section4.specialRegime",
      code: "invalid_combination",
    });
  });

  it("requires a TSS status, including an explicit not-applicable answer", () => {
    const data = completedData();
    data.section4.tss = [];

    expect(validateSupplierData(data)).toContainEqual({
      path: "section4.tss",
      code: "required",
    });

    data.section4.tss = ["na"];
    expect(validateSupplierData(data)).toEqual([]);

    data.section4.tss = ["na", "aldia"];
    expect(validateSupplierData(data)).toContainEqual({
      path: "section4.tss",
      code: "required",
    });
  });

  it("normalizes human-readable fields while preserving IDs and technical values", () => {
    const data = completedData();
    data.section1.legalName = "  PROVEEDOR   del   NORTE SRL  ";
    data.section2.contacts[0].email = " ANA@EXAMPLE.COM ";
    data.section5.accountHolderId = "13-123 4567";
    data.section3.relatedCompanies = "EMPRESA UNO\n  EMPRESA DOS";

    const normalized = normalizeSupplierData(data);
    expect(normalized.section1.legalName).toBe("Proveedor Del Norte SRL");
    expect(normalized.section2.contacts[0].email).toBe("ana@example.com");
    expect(normalized.section5.accountHolderId).toBe("13-123 4567");
    expect(normalized.section3.relatedCompanies).toBe("Empresa Uno\nEmpresa Dos");
    data.section1.legalName = "JUAN ";
    expect(normalizeSupplierData(data, false).section1.legalName).toBe("Juan ");
  });
});
