import { describe, expect, it } from "vitest";
import { emptyData } from "@/lib/types";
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
  data.section4.tss = ["aldia"];
  data.section5 = {
    ...data.section5,
    bank: "Banco",
    accountHolder: "Proveedor SRL",
    accountHolderId: "131234567",
    accountType: ["corriente"],
    currency: "DOP",
    accountNumber: "123456",
    swift: "N/A",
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
  data.section9.documents = [
    { ref: "A", checked: true, note: "" },
    { ref: "B", checked: true, note: "" },
    { ref: "C", checked: true, note: "" },
    { ref: "D", checked: true, note: "" },
    { ref: "E", checked: true, note: "" },
    { ref: "F", checked: true, note: "" },
    { ref: "G", checked: true, note: "" },
    { ref: "I", checked: true, note: "" },
    { ref: "J", checked: true, note: "" },
    { ref: "K", checked: true, note: "" },
  ];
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
});
