import { documentCatalog, requiredDocumentRefs, type SupplierData } from "@/lib/types";

export interface SupplierValidationIssue {
  path: string;
  code:
    | "required"
    | "invalid_email"
    | "minimum_references"
    | "mismatched_account_holder"
    | "mismatched_account_holder_id"
    | "duplicate_contact"
    | "duplicate_reference"
    | "required_document_note"
    | "invalid_combination";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hasText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const values = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const normalizeIdentity = (value: unknown): string =>
  typeof value === "string"
    ? value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "")
    : "";

const normalizeIdentifier = (value: unknown): string =>
  typeof value === "string" ? value.replace(/[^a-z0-9]/gi, "").toLocaleLowerCase() : "";

export function validateSupplierData(data: SupplierData): SupplierValidationIssue[] {
  const root = data as unknown as Record<string, unknown>;
  const section = (name: string): Record<string, unknown> =>
    isRecord(root[name]) ? root[name] : {};
  const issues: SupplierValidationIssue[] = [];
  const required = (path: string, value: unknown) => {
    if (!hasText(value)) issues.push({ path, code: "required" });
  };
  const requiredChoice = (path: string, value: unknown, allowed: string[]) => {
    if (typeof value !== "string" || !allowed.includes(value)) {
      issues.push({ path, code: "required" });
    }
  };
  const requiredList = (path: string, value: unknown, allowed: string[]) => {
    const selected = values(value);
    if (
      !selected.some(
        (item) =>
          typeof item === "string" &&
          (allowed.length === 0 ? item.trim().length > 0 : allowed.includes(item))
      )
    ) {
      issues.push({ path, code: "required" });
    }
  };

  const s1 = section("section1");
  requiredChoice("section1.providerType", s1.providerType, ["fisica", "juridica"]);
  requiredChoice("section1.isContractor", s1.isContractor, ["si", "no"]);
  for (const key of [
    "legalName",
    "commercialName",
    "taxId",
    "nationality",
    "foundedDate",
    "legalAddress",
    "provinceCountry",
    "phoneEmail",
    "website",
    "mainEconomicActivity",
    "goodsServices",
  ]) {
    required(`section1.${key}`, s1[key]);
  }
  if (s1.providerType === "juridica") {
    required("section1.registryNo", s1.registryNo);
    required("section1.registryExpiry", s1.registryExpiry);
  }
  required("section1.exporterCode", s1.exporterCode);
  const exporterCode = hasText(s1.exporterCode) ? s1.exporterCode.trim().toLowerCase() : "";
  if (exporterCode && !["n/a", "na", "no aplica"].includes(exporterCode)) {
    required("section1.exporterCodeExpiry", s1.exporterCodeExpiry);
  }

  const s2 = section("section2");
  const contacts = values(s2.contacts);
  if (contacts.length === 0) issues.push({ path: "section2.contacts", code: "required" });
  const seenContactEmails = new Set<string>();
  const seenContactNamesAndPhones = new Set<string>();
  contacts.forEach((value, index) => {
    const contact = isRecord(value) ? value : {};
    for (const key of ["role", "name", "position", "phone", "email"]) {
      required(`section2.contacts.${index}.${key}`, contact[key]);
    }
    if (
      hasText(contact.email) &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())
    ) {
      issues.push({ path: `section2.contacts.${index}.email`, code: "invalid_email" });
    }
    const email =
      typeof contact.email === "string" ? contact.email.trim().toLocaleLowerCase() : "";
    const name = normalizeIdentity(contact.name);
    const phone = normalizeIdentifier(contact.phone);
    const nameAndPhone = `${name}:${phone}`;
    const duplicate =
      (email !== "" && seenContactEmails.has(email)) ||
      (name !== "" && phone !== "" && seenContactNamesAndPhones.has(nameAndPhone));
    if (duplicate) {
      issues.push({ path: `section2.contacts.${index}`, code: "duplicate_contact" });
    }
    if (email) seenContactEmails.add(email);
    if (name !== "" && phone !== "") seenContactNamesAndPhones.add(nameAndPhone);
  });

  const s3 = section("section3");
  if (s1.providerType === "juridica") {
    required("section3.legalRepName", s3.legalRepName);
    required("section3.legalRepId", s3.legalRepId);
    required("section3.shareholders", s3.shareholders);
  }
  requiredChoice("section3.pep", s3.pep, ["si", "no"]);
  if (s3.pep === "si") required("section3.pepDetail", s3.pepDetail);
  requiredChoice("section3.relatedToSbc", s3.relatedToSbc, ["si", "no"]);
  if (s3.relatedToSbc === "si") {
    required("section3.relatedToSbcDetail", s3.relatedToSbcDetail);
  }
  required("section3.relatedCompanies", s3.relatedCompanies);

  const s4 = section("section4");
  requiredList("section4.taxReceipts", s4.taxReceipts, ["ncf", "ecf", "na"]);
  requiredChoice("section4.taxCondition", s4.taxCondition, ["aldia", "acuerdo", "pendiente"]);
  requiredList("section4.tss", s4.tss, ["aldia", "noEmpleados", "na", "pendiente"]);
  required("section4.withholdings", s4.withholdings);
  requiredList(
    "section4.specialRegime",
    s4.specialRegime,
    ["mipyme", "mipymeMujer", "zonaFranca", "exento", "otro", "na"]
  );
  if (values(s4.specialRegime).includes("na") && values(s4.specialRegime).length > 1) {
    issues.push({ path: "section4.specialRegime", code: "invalid_combination" });
  }
  if (values(s4.specialRegime).includes("otro")) {
    required("section4.specialRegimeOther", s4.specialRegimeOther);
  }

  const s5 = section("section5");
  for (const key of ["bank", "accountHolder", "accountHolderId", "accountNumber", "swift"]) {
    required(`section5.${key}`, s5[key]);
  }
  if (
    hasText(s1.legalName) &&
    hasText(s5.accountHolder) &&
    normalizeIdentity(s1.legalName) !== normalizeIdentity(s5.accountHolder)
  ) {
    issues.push({ path: "section5.accountHolder", code: "mismatched_account_holder" });
  }
  if (
    hasText(s1.taxId) &&
    hasText(s5.accountHolderId) &&
    normalizeIdentifier(s1.taxId) !== normalizeIdentifier(s5.accountHolderId)
  ) {
    issues.push({ path: "section5.accountHolderId", code: "mismatched_account_holder_id" });
  }
  requiredList("section5.accountType", s5.accountType, ["corriente", "ahorros"]);
  requiredChoice("section5.currency", s5.currency, ["DOP", "USD", "EUR", "otra"]);
  if (s5.currency === "otra") required("section5.currencyOther", s5.currencyOther);
  requiredList(
    "section5.paymentTerms",
    s5.paymentTerms,
    ["contado", "credito", "anticipo", "contraEntrega"]
  );
  if (values(s5.paymentTerms).includes("credito")) required("section5.creditDays", s5.creditDays);
  if (values(s5.paymentTerms).includes("anticipo")) required("section5.advancePct", s5.advancePct);
  requiredChoice("section5.offersCredit", s5.offersCredit, ["si", "no"]);
  if (s5.offersCredit === "si") {
    requiredList("section5.creditCompanies", s5.creditCompanies, []);
  }

  const s6 = section("section6");
  for (const key of ["yearsExperience", "supplyCapacity", "avgDeliveryTime", "warrantyPolicy", "brands"]) {
    required(`section6.${key}`, s6[key]);
  }
  requiredList("section6.coverage", s6.coverage, ["local", "nacional", "internacional"]);
  if (values(s6.coverage).includes("internacional")) {
    required("section6.coverageDetail", s6.coverageDetail);
  }

  const s7 = section("section7");
  const references = values(s7.references);
  const seenReferenceClients = new Set<string>();
  if (references.length < 2) {
    issues.push({ path: "section7.references", code: "minimum_references" });
  }
  references.forEach((value, index) => {
    const reference = isRecord(value) ? value : {};
    for (const key of ["client", "contact", "phoneEmail", "product"]) {
      required(`section7.references.${index}.${key}`, reference[key]);
    }
    const client = normalizeIdentity(reference.client);
    if (client && seenReferenceClients.has(client)) {
      issues.push({ path: `section7.references.${index}.client`, code: "duplicate_reference" });
    }
    if (client) seenReferenceClients.add(client);
  });

  const s8 = section("section8");
  const compliance = values(s8.compliance);
  for (let index = 0; index < 6; index++) {
    const entry = compliance[index];
    const answer = isRecord(entry) ? entry : {};
    requiredChoice(`section8.compliance.${index}.answer`, answer.answer, ["si", "no"]);
    if (answer.answer === "si") {
      required(`section8.compliance.${index}.explanation`, answer.explanation);
    }
  }

  const s9 = section("section9");
  const documents = values(s9.documents);
  for (const document of documentCatalog) {
    const entry = documents.find(
      (value) => isRecord(value) && value.ref === document.ref
    );
    if (!isRecord(entry) || !hasText(entry.note)) {
      issues.push({
        path: `section9.documents.${document.ref}.note`,
        code: "required_document_note",
      });
    }
  }
  const checkedRefs = new Set(
    documents
      .filter((document) => isRecord(document) && document.checked === true)
      .map((document) => (isRecord(document) ? document.ref : null))
  );
  const missingDocuments = requiredDocumentRefs({
    providerType: typeof s1.providerType === "string" ? s1.providerType : "",
    nationality: typeof s1.nationality === "string" ? s1.nationality : "",
    isContractor: typeof s1.isContractor === "string" ? s1.isContractor : "",
  }).filter((ref) => !checkedRefs.has(ref));
  if (missingDocuments.length > 0) {
    issues.push({ path: "section9.documents", code: "required" });
  }

  const s10 = section("section10");
  const authorizations = new Set(values(s10.authorizations));
  if ([0, 1, 2, 3].some((index) => !authorizations.has(String(index)))) {
    issues.push({ path: "section10.authorizations", code: "required" });
  }

  const s11 = section("section11");
  required("section11.signerName", s11.signerName);
  required("section11.signerRole", s11.signerRole);
  required("section11.signedDate", s11.signedDate);
  required("section11.signatureDataUrl", s11.signatureDataUrl);
  if (s11.signatureConsent !== true) {
    issues.push({ path: "section11.signatureConsent", code: "required" });
  }

  return issues;
}
