"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { LangToggle } from "@/components/LangToggle";
import { useI18n } from "@/lib/i18n";
import {
  documentCatalog,
  emptyData,
  requiredDocumentRefs,
  type DocumentRow,
  type RegistrationRow,
  type SupplierData,
} from "@/lib/types";
import { cn, todayISO } from "@/lib/utils";
import { SIGNATURE_REF, WARRANTY_REF } from "@/lib/upload-policy";
import {
  Section1,
  Section2,
  Section3,
  Section4,
  Section5,
  Section6,
  Section7,
  Section8,
  Section10,
  Section11,
} from "./sections";
import { SignaturePad } from "./SignaturePad";
import { DocumentsStep } from "./DocumentsStep";
import { ReviewStep } from "./ReviewStep";
import { uploadDocument } from "@/lib/upload-client";
import { validateSupplierData } from "@/lib/supplier-validation";
import { normalizeSupplierData } from "@/lib/supplier-form-format";
import type { AdmVendorClass } from "@/lib/adm";

const TITLE_STEPS = [
  "wizard.steps.0",
  "wizard.steps.1",
  "wizard.steps.2",
  "wizard.steps.3",
  "wizard.steps.4",
  "wizard.steps.5",
  "wizard.steps.6",
  "wizard.steps.7",
  "wizard.steps.8",
  "wizard.steps.9",
  "wizard.steps.10",
] as const;

const SUB_STEPS = [
  "wizard.stepSub.0",
  "wizard.stepSub.1",
  "wizard.stepSub.2",
  "wizard.stepSub.3",
  "wizard.stepSub.4",
  "wizard.stepSub.5",
  "wizard.stepSub.6",
  "wizard.stepSub.7",
  "wizard.stepSub.8",
  "wizard.stepSub.9",
  "wizard.stepSub.10",
] as const;

const TOTAL_STEPS = 11;

function normalizeContacts(initial: SupplierData | null): SupplierData["section2"] {
  const contacts = initial?.section2?.contacts;
  if (!Array.isArray(contacts) || contacts.length === 0) {
    return emptyData().section2;
  }
  return {
    contacts: contacts.map((c) => ({
      role: c.role ?? "representante",
      name: c.name ?? "",
      position: c.position ?? "",
      phone: c.phone ?? "",
      email: c.email ?? "",
    })),
  };
}

function normalizeReferences(initial: SupplierData | null): SupplierData["section7"] {
  const references = (initial?.section7?.references ?? []).map((reference) => ({
    client: reference.client ?? "",
    contact: reference.contact ?? "",
    phoneEmail: reference.phoneEmail ?? "",
    product: reference.product ?? "",
  }));
  return {
    references: [
      ...references,
      ...emptyData().section7.references.slice(references.length, 2),
    ],
  };
}

function initData(initial: SupplierData | null, editable: boolean): SupplierData {
  const base = emptyData();
  const withDefaultDate = (
    s11: SupplierData["section11"]
  ): SupplierData["section11"] =>
    editable && !s11.signedDate ? { ...s11, signedDate: todayISO() } : s11;
  if (initial) {
    const savedDocuments = initial.section9?.documents ?? [];
    const result: SupplierData = {
      ...base,
      ...initial,
      section1: { ...base.section1, ...initial.section1 },
      section2: normalizeContacts(initial),
      section3: { ...base.section3, ...initial.section3 },
      section4: { ...base.section4, ...initial.section4 },
      section5: { ...base.section5, ...initial.section5 },
      section6: { ...base.section6, ...initial.section6 },
      section7: normalizeReferences(initial),
      section8: { ...base.section8, ...initial.section8 },
      section9: {
        documents: documentCatalog.map((document) => {
          const saved = savedDocuments.find((item) => item.ref === document.ref);
          return {
            ref: document.ref,
            checked: saved?.checked ?? false,
            note: saved?.note ?? "",
          };
        }),
      },
      section10: { ...base.section10, ...initial.section10 },
      section11: withDefaultDate({ ...base.section11, ...initial.section11 }),
    };
    return editable ? normalizeSupplierData(result) : result;
  }
  base.section9.documents = documentCatalog.map((d) => ({
    ref: d.ref,
    checked: false,
    note: "",
  }));
  base.section11 = withDefaultDate(base.section11);
  return editable ? normalizeSupplierData(base) : base;
}

export function SupplierWizard({
  token,
  initial,
  registration,
  requestNote,
  requestNoteUnavailable,
  lang,
}: {
  token: string;
  initial: SupplierData | null;
  registration: RegistrationRow | null;
  requestNote: string | null;
  requestNoteUnavailable: boolean;
  lang: "es" | "en";
}) {
  const { t, lang: currentLang, setLang } = useI18n();
  const editable =
    !registration || ["BORRADOR", "SOLICITUD_CAMBIOS"].includes(registration.status);
  const [data, setDataState] = useState<SupplierData>(() => initData(initial, editable));
  const [step, setStep] = useState(() => {
    const last = initial?._ui?.lastStep;
    if (typeof last === "number" && last >= 0 && last <= TOTAL_STEPS) {
      return Math.min(Math.floor(last), TOTAL_STEPS);
    }
    return 0;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<
    "idle" | "pending" | "saving" | "saved" | "error"
  >("idle");
  const [attached, setAttached] = useState<DocumentRow[]>([]);
  const [vendorClasses, setVendorClasses] = useState<AdmVendorClass[]>([]);
  const [vendorClassesLoading, setVendorClassesLoading] = useState(true);
  const [vendorClassesError, setVendorClassesError] = useState(false);
  const [vendorClassesRetry, setVendorClassesRetry] = useState(0);
  const [onedriveOn, setOnedriveOn] = useState(true);
  const [submission, setSubmission] = useState(
    Boolean(
      registration &&
        !["BORRADOR", "SOLICITUD_CAMBIOS"].includes(registration.status)
    )
  );
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const dirtyRef = useRef(false);
  const autosaveVersionRef = useRef(0);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(false);
  const uploadLockRef = useRef(false);
  const [uploading, setUploading] = useState(false);

  const setData = useCallback((update: SupplierData | ((d: SupplierData) => SupplierData)) => {
    setDataState((prev) => {
      const updated = typeof update === "function" ? update(prev) : update;
      const next = editable ? normalizeSupplierData(updated, false) : updated;
      if (JSON.stringify(next) !== JSON.stringify(prev)) dirtyRef.current = true;
      return next;
    });
  }, [editable]);

  // Initial language from invitation and persisted preferences
  useEffect(() => {
    setLang(lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/adm/vendor-classes?token=${encodeURIComponent(token)}`)
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(body?.vendorClasses)) {
          throw new Error(body?.error || "vendor_classes_load_failed");
        }
        if (!cancelled) setVendorClasses(body.vendorClasses);
      })
      .catch(() => {
        if (!cancelled) setVendorClassesError(true);
      })
      .finally(() => {
        if (!cancelled) setVendorClassesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, vendorClassesRetry]);

  // Load attached documents and OneDrive status once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (token) {
        const [docsRes, odRes] = await Promise.all([
          fetch(`/api/upload/list?token=${encodeURIComponent(token)}`),
          fetch("/api/onedrive/status"),
        ]);
        const docs = await docsRes.json().catch(() => null);
        const od = await odRes.json().catch(() => null);
        if (!cancelled) {
          if (Array.isArray(docs?.documents)) setAttached(docs.documents);
          setOnedriveOn(od?.configured === true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave draft (debounced).
  useEffect(() => {
    if (!editable) return;
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    if (!dirtyRef.current) return;
    const version = ++autosaveVersionRef.current;
    setAutosaveStatus("pending");
    const id = setTimeout(async () => {
      autosaveTimerRef.current = null;
      dirtyRef.current = false;
      setSaving(true);
      setAutosaveStatus("saving");
      try {
        const res = await fetch("/api/registration/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, data, language: currentLang }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.registration?.id) {
          throw new Error(json?.message || json?.error || "draft_save_failed");
        }
        if (version === autosaveVersionRef.current) {
          setSavedAt(Date.now());
          setAutosaveStatus("saved");
        }
      } catch {
        if (version === autosaveVersionRef.current) {
          dirtyRef.current = true;
          setAutosaveStatus("error");
        }
      } finally {
        setSaving(false);
      }
    }, 1200);
    autosaveTimerRef.current = id;
    return () => {
      clearTimeout(id);
      if (autosaveTimerRef.current === id) autosaveTimerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, editable]);

  const validateStep = useCallback(
    (idx: number): Record<string, string> => {
      const errs: Record<string, string> = {};
      const sectionName = `section${idx + 1}`;
      const issues = validateSupplierData(data).filter((issue) =>
        issue.path.startsWith(`${sectionName}.`)
      );
      if (issues.length > 0) errs._step = t("validation.fillRequired");

      for (const issue of issues) {
        const messageByCode: Record<typeof issue.code, string> = {
          required: t("validation.requiredField"),
          invalid_email: t("validation.invalidEmail"),
          minimum_references: t("validation.minimumReferences"),
          mismatched_account_holder: t("validation.accountHolderMismatch"),
          mismatched_account_holder_id: t("validation.accountHolderIdMismatch"),
          duplicate_contact: t("validation.duplicateContact"),
          duplicate_reference: t("validation.duplicateReference"),
          required_document_note: t("validation.documentNoteRequired"),
          invalid_combination: t("validation.specialRegimeExclusive"),
        };
        const message = messageByCode[issue.code];
        if (issue.path === "section1.providerType") errs["s1.providerType"] = message;
        if (issue.path === "section1.legalName") errs["s1.legalName"] = message;
        if (issue.path === "section1.taxId") errs["s1.taxId"] = message;
        if (issue.path === "section1.registryNo") errs["s1.registryNo"] = message;
        if (issue.path === "section1.nationality") errs["s1.nationality"] = message;
        if (issue.path === "section1.vendorClassId") errs["s1.vendorClassId"] = message;
        if (issue.path === "section7.references") errs["s7.references"] = message;
        const contactDuplicate = /^section2\.contacts\.(\d+)$/.exec(issue.path);
        if (contactDuplicate) errs[`s2.contacts.${contactDuplicate[1]}`] = message;
        const referenceDuplicate = /^section7\.references\.(\d+)\.client$/.exec(issue.path);
        if (referenceDuplicate) errs[`s7.references.${referenceDuplicate[1]}`] = message;
        if (issue.path === "section5.accountHolder") errs["s5.accountHolder"] = message;
        if (issue.path === "section5.accountHolderId") errs["s5.accountHolderId"] = message;
        if (issue.path === "section4.withholdings") errs["s4.withholdings"] = message;
        if (issue.path === "section4.specialRegime") errs["s4.specialRegime"] = message;
        const documentNote = /^section9\.documents\.([^.]+)\.note$/.exec(issue.path);
        if (documentNote) errs[`s9.note.${documentNote[1]}`] = message;
        if (issue.path === "section9.documents") {
          const required = requiredDocumentRefs({
            providerType: data.section1.providerType,
            nationality: data.section1.nationality,
            isContractor: data.section1.isContractor,
          });
          const missing = required.filter(
            (ref) => !data.section9.documents.find((document) => document.ref === ref)?.checked
          );
          errs.s9 = t("validation.documentsRequired", { refs: missing.join(", ") });
        }
        if (issue.path === "section10.authorizations") errs.s10 = t("validation.acceptAuth");
        if (issue.path === "section11.signerName") errs["s11.signerName"] = message;
        if (issue.path === "section11.signatureDataUrl") errs["s11.signature"] = t("validation.signRequired");
        if (issue.path === "section11.signatureConsent") errs["s11.consent"] = t("validation.mustAgree");
      }
      return errs;
    },
    [data, t]
  );

  const persistStep = (idx: number) => {
    setData((d) => ({
      ...d,
      _ui: { ...(d._ui ?? {}), lastStep: Math.min(idx, TOTAL_STEPS) },
    }));
  };

  const goto = (idx: number) => {
    const target = Math.max(0, Math.min(idx, TOTAL_STEPS));
    setErrors({});
    setStep(target);
    persistStep(target);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const next = () => {
    const errs = validateStep(step);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setErrors({});
    const target = Math.min(step + 1, TOTAL_STEPS);
    setStep(target);
    persistStep(target);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const ensureDraft = async (): Promise<string> => {
    const res = await fetch("/api/registration/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, data, language: currentLang }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.registration?.id) {
      throw new Error(json?.message || json?.error || "draft_save_failed");
    }
    return json.registration.id as string;
  };

  // Uploads a document right after the supplier selects it, so the UI can show
  // live progress instead of waiting until draft save / submit.
  const uploadDocumentFile = async (
    ref: string,
    file: File,
    onProgress: (pct: number) => void
  ): Promise<DocumentRow> => {
    if (uploadLockRef.current) throw new Error("upload_in_progress");
    uploadLockRef.current = true;
    setUploading(true);
    try {
      const registrationId = await ensureDraft();
      const doc = await uploadDocument({ token, registrationId, ref, file, onProgress });
      const previous = attached.filter((a) => a.ref === ref);
      for (const old of previous) {
        await fetch(`/api/upload/${old.id}?token=${encodeURIComponent(token)}`, {
          method: "DELETE",
        }).catch(() => null);
      }
      setAttached((current) => [...current.filter((a) => a.ref !== ref), doc]);
      setSavedAt(Date.now());
      return doc;
    } finally {
      uploadLockRef.current = false;
      setUploading(false);
    }
  };

  const removeDocumentFile = async (doc: DocumentRow): Promise<boolean> => {
    const res = await fetch(`/api/upload/${doc.id}?token=${encodeURIComponent(token)}`, {
      method: "DELETE",
    });
    if (!res.ok) return false;
    setAttached((current) => current.filter((d) => d.id !== doc.id));
    setSavedAt(Date.now());
    return true;
  };

  const saveDraftAndUpload = async (): Promise<DocumentRow[]> => {
    const registrationId = await ensureDraft();
    let uploaded = [...attached];

    // Digital signature → persist the image inside the supplier's SharePoint folder.
    const signatureDataUrl = data.section11.signatureDataUrl;
    if (signatureDataUrl && onedriveOn) {
      for (const d of uploaded.filter((x) => x.ref === SIGNATURE_REF)) {
        await fetch(`/api/upload/${d.id}?token=${encodeURIComponent(token)}`, {
          method: "DELETE",
        }).catch(() => null);
      }
      uploaded = uploaded.filter((x) => x.ref !== SIGNATURE_REF);
      const blob = await (await fetch(signatureDataUrl)).blob();
      const file = new File([blob], "Firma.png", { type: blob.type || "image/png" });
      const sigDoc = await uploadDocument({ token, registrationId, ref: SIGNATURE_REF, file });
      uploaded.push(sigDoc);
    }

    // Replace semantics: a re-uploaded ref must supersede the previous one, so
    // stale documents never show up again in the form.
    const uploadedByRef = new Map<string, DocumentRow>();
    for (const d of uploaded) uploadedByRef.set(d.ref, d);
    uploaded = [...uploadedByRef.values()];
    setAttached([...uploaded]);
    setSavedAt(Date.now());
    return uploaded;
  };

  const saveDraft = async () => {
    const version = autosaveVersionRef.current;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setSavingDraft(true);
    setAutosaveStatus("saving");
    setSubmitError(null);
    setDraftMessage(null);
    try {
      await saveDraftAndUpload();
      if (version === autosaveVersionRef.current) {
        dirtyRef.current = false;
        setAutosaveStatus("saved");
      }
      setDraftMessage(t("submit.draftSaved"));
    } catch (error) {
      if (version === autosaveVersionRef.current) {
        dirtyRef.current = true;
        setAutosaveStatus("error");
      }
      setSubmitError(error instanceof Error ? `${t("docs.error")}: ${error.message}` : t("docs.error"));
    } finally {
      setSavingDraft(false);
    }
  };

  const submit = async () => {
    let invalidStep = -1;
    for (let idx = 0; idx < TOTAL_STEPS; idx++) {
      const errs = validateStep(idx);
      if (Object.keys(errs).length > 0) {
        invalidStep = idx;
        setErrors(errs);
        setStep(idx);
        break;
      }
    }
    if (invalidStep >= 0) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setDraftMessage(null);
    try {
      const uploaded = await saveDraftAndUpload();
      const missingDocs = data.section9.documents.filter(
        (document) =>
          document.checked && !uploaded.some((attachedDoc) => attachedDoc.ref === document.ref)
      );
      if (missingDocs.length > 0) {
        setSubmitError(t("docs.missingCheckedDocuments", { n: missingDocs.length }));
        setStep(8);
        persistStep(8);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      const res = await fetch("/api/registration/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, data, language: currentLang }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.registration) {
        setSubmission(true);
        window.scrollTo({ top: 0 });
      } else if (json?.error === "already_submitted") {
        setSubmission(true);
      } else {
        throw new Error(json?.message || json?.error || `submit_failed_${res.status}`);
      }
    } catch (error) {
      setSubmitError(error instanceof Error ? `${t("docs.error")}: ${error.message}` : t("docs.error"));
    } finally {
      setSubmitting(false);
    }
  };

  const setDocuments = (docs: SupplierData["section9"]["documents"]) =>
    setData((d) => ({ ...d, section9: { documents: docs } }));

  const currentTitle = TITLE_STEPS[Math.min(step, TOTAL_STEPS - 1)];
  const currentSub = SUB_STEPS[Math.min(step, TOTAL_STEPS - 1)];
  const progress = Math.round(((step + 1) / TOTAL_STEPS) * 100);

  if (submission) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-navy-800/10 bg-white p-8 text-center shadow-sm">
        <div
          aria-hidden="true"
          className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-success/10 text-xl font-bold text-success"
        >
          ✓
        </div>
        <h1 className="mt-4 text-2xl font-semibold text-navy-900">
          {t("submit.submitSuccessTitle")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("submit.submitSuccessSub")}
        </p>
      </div>
    );
  }

  return (
    <div className="[&_button]:uppercase [&_button]:tracking-wide">
      {registration?.status === "SOLICITUD_CAMBIOS" && (
        <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50/90 p-5 shadow-xs">
          <div className="flex items-start gap-3.5">
            <div className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-rose-200 text-xs font-bold text-rose-800">
              !
            </div>
            <div className="flex-1 text-xs">
              <h3 className="font-display text-sm font-bold text-rose-950">
                Atención: Subsanación de Información Requerida
              </h3>
              <p className="mt-1 text-rose-900 leading-relaxed">
                {t("wizard.requestChangesIntro")}
              </p>
              {requestNote ? (
                <div className="mt-3 rounded-xl border border-rose-200 bg-white/90 p-3 text-[12.5px] leading-relaxed text-rose-950">
                  <p className="mb-1 font-semibold">{t("wizard.requestChangesInstructions")}</p>
                  <p className="whitespace-pre-line">{requestNote}</p>
                </div>
              ) : requestNoteUnavailable ? (
                <p role="alert" className="mt-3 text-rose-800">
                  {t("wizard.requestChangesUnavailable")}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      )}
      <div className="mb-6 sm:mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[12px] font-medium uppercase tracking-[0.18em] text-navy-700">
            Sánchez Business & Corp.
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {editable && autosaveStatus !== "idle" && (
              <div
                aria-live="polite"
                className={`flex items-center gap-2 text-[11px] sm:text-[12px] ${
                  autosaveStatus === "error" ? "text-danger" : "text-ink-muted"
                }`}
              >
                <span role={autosaveStatus === "error" ? "alert" : "status"}>
                  {autosaveStatus === "pending"
                    ? t("wizard.autosave.pending")
                    : saving || autosaveStatus === "saving"
                      ? t("wizard.autosave.saving")
                      : autosaveStatus === "error"
                        ? t("wizard.autosave.error")
                        : savedAt
                          ? `${t("wizard.autosave.saved")} · ${new Date(savedAt).toLocaleTimeString(currentLang, { hour: "2-digit", minute: "2-digit" })}`
                          : t("wizard.autosave.saved")}
                </span>
                {autosaveStatus === "error" && (
                  <button
                    type="button"
                    onClick={() => void saveDraft()}
                    disabled={savingDraft || submitting || uploading}
                    className="font-semibold underline underline-offset-2 disabled:opacity-50"
                  >
                    {t("wizard.autosave.retry")}
                  </button>
                )}
              </div>
            )}
            <LangToggle />
          </div>
        </div>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
          {t(currentTitle as never)}
        </h1>
        <p className="mt-1 text-sm text-ink-soft">{t(currentSub as never)}</p>
        <div className="mt-5">
          <div className="flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-navy-800/10">
              <div
                className="h-full rounded-full bg-navy-800 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className="text-xs tabular-nums text-ink-muted">
              {Math.min(step + 1, TOTAL_STEPS)} / {TOTAL_STEPS}
            </span>
          </div>
<p className="mt-1.5 text-[12px] text-ink-muted">
          {t("wizard.progress")}: {t(currentTitle as never)}
        </p>
        <nav
          aria-label="Secciones (móvil)"
          className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden"
        >
          {TITLE_STEPS.map((key, i) => {
            const active = i === step && step < TOTAL_STEPS;
            const done = i < step;
            return (
              <button
                key={key}
                type="button"
                onClick={() => goto(i)}
                title={t(key as never) as string}
                className={cn(
                  "grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold transition-colors",
                  active
                    ? "bg-navy-800 text-white"
                    : done
                      ? "bg-navy-800/10 text-navy-800"
                      : "bg-navy-800/5 text-ink-muted"
                )}
              >
                {done ? "✓" : i + 1}
              </button>
            );
          })}
        </nav>
      </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[240px_1fr] lg:gap-8">
        <nav aria-label="Secciones" className="hidden lg:block">
          <ol className="sticky top-24 space-y-1">
            {TITLE_STEPS.map((key, i) => {
              const active = i === step && step < TOTAL_STEPS;
              const done = i < step;
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => goto(i)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left text-[13px] transition-colors",
                      active ? "bg-navy-800 text-white shadow-sm" : "text-ink-soft hover:bg-navy-800/5"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10.5px] font-semibold",
                        active
                          ? "bg-white/15 text-white"
                          : done
                            ? "bg-navy-800 text-white"
                            : "bg-navy-800/10 text-ink-soft"
                      )}
                    >
                      {done ? "✓" : i + 1}
                    </span>
                    <span className={cn(active && "font-medium")}>{t(key as never)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="min-w-0">
          <div className="rounded-3xl border border-navy-800/10 bg-white p-5 shadow-[0_6px_24px_rgba(10,28,49,0.08)] sm:p-10">
            {errors._step && (
              <p role="alert" className="mb-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-[13px] text-danger">
                {errors._step}
              </p>
            )}
            {errors["s9"] && step === 8 && (
              <p className="mb-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-[13px] text-danger">
                {errors["s9"]}
              </p>
            )}
            {errors["s10"] && step === 9 && (
              <p className="mb-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-[13px] text-danger">
                {errors["s10"]}
              </p>
            )}

            {step === 0 && (
              <Section1
                data={data}
                set={setData}
                errors={errors}
                vendorClasses={vendorClasses}
                vendorClassesLoading={vendorClassesLoading}
                vendorClassesError={vendorClassesError}
                onRetryVendorClasses={() => {
                  setVendorClassesLoading(true);
                  setVendorClassesError(false);
                  setVendorClassesRetry((count) => count + 1);
                }}
              />
            )}
            {step === 1 && <Section2 data={data} set={setData} errors={errors} />}
            {step === 2 && <Section3 data={data} set={setData} errors={errors} />}
            {step === 3 && <Section4 data={data} set={setData} errors={errors} />}
            {step === 4 && <Section5 data={data} set={setData} errors={errors} />}
            {step === 5 && (
              <Section6
                data={data}
                set={setData}
                errors={errors}
                warranty={{
                  attached,
                  uploading,
                  onedriveOn,
                  onPick: async (file, onProgress) => {
                    await uploadDocumentFile(WARRANTY_REF, file, onProgress);
                  },
                  onRemove: async (doc) => {
                    const removed = await removeDocumentFile(doc);
                    if (!removed) window.alert(t("docs.removeFailed"));
                    return removed;
                  },
                }}
              />
            )}
            {step === 6 && <Section7 data={data} set={setData} errors={errors} />}
            {step === 7 && <Section8 data={data} set={setData} errors={errors} />}
            {step === 8 && (
              <DocumentsStep
                documents={data.section9.documents}
                errors={errors}
                profile={{
                  providerType: data.section1.providerType,
                  nationality: data.section1.nationality,
                  isContractor: data.section1.isContractor,
                }}
                setDocuments={setDocuments}
                token={token}
                attached={attached}
                setAttached={setAttached}
                uploadFile={uploadDocumentFile}
                onedriveOn={onedriveOn}
                uploading={uploading}
              />
            )}
            {step === 9 && <Section10 data={data} set={setData} errors={errors} />}
            {step === 10 && (
              <Section11
                data={data}
                set={setData}
                errors={errors}
                signaturePad={
                  <SignaturePad
                    value={data.section11.signatureDataUrl}
                    onChange={(v) =>
                      setData((d) => ({
                        ...d,
                        section11: { ...d.section11, signatureDataUrl: v },
                      }))
                    }
                  />
                }
              />
            )}
            {step === TOTAL_STEPS && (
              <div>
                <p className="mb-5 text-sm text-ink-muted">{t("wizard.reviewNote")}</p>
                <ReviewStep
                  data={data}
                  attached={attached}
                  documents={data.section9.documents}
                  onEdit={goto}
                />
              </div>
            )}
          </div>

          {step < TOTAL_STEPS ? (
            <div className="sticky bottom-3 z-10 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-navy-800/10 bg-white/95 p-3 shadow-[0_4px_16px_rgba(10,28,49,0.08)] backdrop-blur">
              {submitError && (
                <p role="alert" className="w-full break-words text-xs text-danger">
                  {submitError}
                </p>
              )}
              {draftMessage && (
                <p role="status" className="w-full text-xs text-success">
                  {draftMessage}
                </p>
              )}
              <Button
                variant="secondary"
                onClick={() => goto(Math.max(0, step - 1))}
                disabled={step === 0}
              >
                ← {t("common.back")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void saveDraft()}
                disabled={savingDraft || submitting || uploading}
              >
                {savingDraft ? t("submit.savingDraft") : t("submit.saveDraft")}
              </Button>
              {step === TOTAL_STEPS - 1 ? (
                <Button onClick={next} size="lg">
                  {t("wizard.finalReview")} →
                </Button>
              ) : (
                <Button onClick={next} size="lg">
                  {t("common.continue")} →
                </Button>
              )}
            </div>
          ) : (
            <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-navy-800/10 bg-white/95 p-3 shadow-[0_4px_16px_rgba(10,28,49,0.08)] backdrop-blur">
              {submitError && (
                <p role="alert" className="mr-auto min-w-0 flex-1 break-words text-xs text-danger">
                  {submitError}
                </p>
              )}
              {draftMessage && (
                <p role="status" className="mr-auto min-w-0 flex-1 text-xs text-success">
                  {draftMessage}
                </p>
              )}
              <Button variant="secondary" onClick={() => goto(TOTAL_STEPS - 1)}>
                ← {t("common.back")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void saveDraft()}
                disabled={savingDraft || submitting || uploading}
              >
                {savingDraft ? t("submit.savingDraft") : t("submit.saveDraft")}
              </Button>
              <Button onClick={() => void submit()} size="lg" disabled={submitting || savingDraft || uploading}>
                {submitting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    {t("common.loading")}
                  </>
                ) : (
                  t("submit.confirmSubmit")
                )}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}