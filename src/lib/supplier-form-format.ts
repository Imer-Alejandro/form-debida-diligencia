import type { SupplierData } from "@/lib/types";

const UPPERCASE_WORDS = new Set(["aba", "cxa", "iban", "llc", "n/a", "ncf", "rnc", "sas", "srl", "swift"]);

function formatSupplierText(value: string): string {
  return value
    .replace(/[ \t]{2,}/g, " ")
    .split(/(\s+)/u)
    .map((part) => {
      if (/^\s+$/u.test(part)) return part;
      return part
        .split(/([-'])/u)
        .map((word) => {
          if (/^[-']$/u.test(word)) return word;
          if (UPPERCASE_WORDS.has(word.replace(/[.,]/g, "").toLocaleLowerCase())) {
            return word.toLocaleUpperCase();
          }
          return word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase();
        })
        .join("");
    })
    .join("");
}

function normalizeSupplierText(value: string, trim: boolean): string {
  const formatted = formatSupplierText(value);
  return trim
    ? formatted
        .split("\n")
        .map((line) => line.trim())
        .join("\n")
    : formatted;
}

export function normalizeSupplierData(data: SupplierData, trimText = true): SupplierData {
  const normalizeText = (value: string) => normalizeSupplierText(value, trimText);
  return {
    ...data,
    section1: {
      ...data.section1,
      legalName: normalizeText(data.section1.legalName),
      commercialName: normalizeText(data.section1.commercialName),
      legalAddress: normalizeText(data.section1.legalAddress),
      provinceCountry: normalizeText(data.section1.provinceCountry),
      mainEconomicActivity: normalizeText(data.section1.mainEconomicActivity),
      goodsServices: normalizeText(data.section1.goodsServices),
    },
    section2: {
      ...data.section2,
      contacts: data.section2.contacts.map((contact) => ({
        ...contact,
        name: normalizeText(contact.name),
        position: normalizeText(contact.position),
        email: contact.email.trim().toLocaleLowerCase(),
      })),
    },
    section3: {
      ...data.section3,
      legalRepName: normalizeText(data.section3.legalRepName),
      shareholders: normalizeText(data.section3.shareholders),
      pepDetail: normalizeText(data.section3.pepDetail),
      relatedToSbcDetail: normalizeText(data.section3.relatedToSbcDetail),
      relatedCompanies: normalizeText(data.section3.relatedCompanies),
    },
    section4: {
      ...data.section4,
      withholdings: normalizeText(data.section4.withholdings),
      specialRegimeOther: normalizeText(data.section4.specialRegimeOther),
    },
    section5: {
      ...data.section5,
      bank: normalizeText(data.section5.bank),
      accountHolder: normalizeText(data.section5.accountHolder),
      currencyOther: normalizeText(data.section5.currencyOther),
    },
    section6: {
      ...data.section6,
      coverageDetail: normalizeText(data.section6.coverageDetail),
      warrantyPolicy: normalizeText(data.section6.warrantyPolicy),
      brands: normalizeText(data.section6.brands),
    },
    section7: {
      ...data.section7,
      references: data.section7.references.map((reference) => ({
        ...reference,
        client: normalizeText(reference.client),
        contact: normalizeText(reference.contact),
        product: normalizeText(reference.product),
      })),
    },
    section8: {
      ...data.section8,
      compliance: data.section8.compliance.map((row) => ({
        ...row,
        explanation: normalizeText(row.explanation),
      })),
    },
    section9: {
      ...data.section9,
      documents: data.section9.documents.map((document) => ({
        ...document,
        note: normalizeText(document.note),
      })),
    },
    section11: {
      ...data.section11,
      signerName: normalizeText(data.section11.signerName),
      signerRole: normalizeText(data.section11.signerRole),
    },
  };
}
