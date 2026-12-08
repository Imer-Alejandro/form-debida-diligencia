"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/utils";
import {
  FIRST_SERVICE_FULFILLMENT,
  FIRST_SERVICE_RECOMMENDATIONS,
  FIRST_SERVICE_REUSE,
  INCIDENT_CONSEQUENCES,
  INCIDENT_EVIDENCE_TYPES,
  INCIDENT_IMPACTS,
  INCIDENT_TYPES,
  QUARTERLY_CRITERIA,
  QUARTERLY_DECISIONS,
  calculateQuarterlyScore,
  classifyQuarterlyScore,
  currentQuarterIncidentCounts,
  todayInSantoDomingo,
  type QuarterlyCriterionId,
} from "@/lib/supplier-performance";
import { IncidentItem } from "@/components/admin/InternalReportsPanel";

type FormType = "FIRST_SERVICE" | "QUARTERLY" | "INCIDENT";
type CriterionInput = { score: string; comments: string };
type FirstServiceForm = {
  area: string;
  productService: string;
  purchaseOrderNo: string;
  serviceDate: string;
  amount: string;
  evaluator: string;
  overallRating: string;
  fulfillment: string;
  fulfillmentObservations: string;
  recommendAgain: string;
  improvementsRequired: string;
  strengths: string;
  improvementAspects: string;
  incidents: string;
  finalRecommendation: string;
  evaluatedBy: string;
  reviewedBy: string;
  evaluationDate: string;
};
type QuarterlyForm = {
  category: string;
  productsServices: string;
  periodStart: string;
  periodEnd: string;
  orderCount: string;
  totalAmount: string;
  areas: string;
  criteria: Record<QuarterlyCriterionId, CriterionInput>;
  metrics: Record<string, string>;
  strengths: string;
  deficiencies: string;
  correctiveActions: string;
  improvementDeadline: string;
  decision: string;
  additionalNotes: string;
  evaluatedBy: string;
  reviewedBy: string;
  evaluationDate: string;
};
type IncidentForm = {
  area: string;
  incidentDate: string;
  reportDate: string;
  reportedBy: string;
  relatedOrder: string;
  productService: string;
  kind: string;
  kindOther: string;
  description: string;
  agreedCondition: string;
  identifiedBreach: string;
  evidenceTypes: string[];
  evidenceOther: string;
  impactLevel: string;
  consequences: string[];
  consequenceOther: string;
  estimatedImpact: string;
  estimatedImpactCurrency: string;
  supplierNotified: boolean;
  supplierNotifiedAt: string;
  supplierResponse: string;
  responsibilityStatus: string;
  correctiveAction: string;
  commitmentDate: string;
  solutionStatus: string;
  internalDecision: string;
  followUpResponsible: string;
  followUpDue: string;
  closedDate: string;
  closingComments: string;
};
type ReviewRow = {
  id: string;
  review_type: "FIRST_SERVICE" | "QUARTERLY";
  period_start: string | null;
  period_end: string | null;
  service_date: string | null;
  decision: string;
  evaluated_at: string;
  weighted_score: number | null;
  classification: string | null;
  next_review_due_at: string | null;
  payload: Record<string, unknown> | null;
};
type IncidentRow = {
  id: string;
  area: string | null;
  incident_date: string | null;
  report_date?: string | null;
  related_order?: string | null;
  product_service?: string | null;
  kind: string | null;
  description: string | null;
  agreed_condition?: string | null;
  identified_breach?: string | null;
  evidence_types?: string[] | null;
  evidence_other?: string | null;
  impact_level?: string | null;
  consequences?: string[] | null;
  consequence_other?: string | null;
  estimated_impact?: number | null;
  estimated_impact_currency?: string | null;
  supplier_notified?: boolean | null;
  supplier_notified_at?: string | null;
  supplier_response?: string | null;
  responsibility_status?: string | null;
  corrective_action?: string | null;
  commitment_date?: string | null;
  solution_status?: string | null;
  internal_decision?: string | null;
  follow_up_responsible?: string | null;
  follow_up_due?: string | null;
  closed_date?: string | null;
  closing_comments?: string | null;
  impact: string | null;
  severity: string;
  status: string;
  recommended_action: string;
  resolution_notes: string | null;
  reported_by: string | null;
  contact: string | null;
  created_at: string;
};
type LegacyServiceRow = {
  id: string;
  area: string | null;
  purchase_date: string | null;
  recommendation: string | null;
  quality: number | null;
  delivery: number | null;
  price: number | null;
  compliance: number | null;
  service: number | null;
  created_at: string;
};
type PanelData = {
  performanceReviews: ReviewRow[];
  incidents: IncidentRow[];
  serviceEvaluations: LegacyServiceRow[];
  registration: { performance_review_due_at: string | null };
  warnings?: string[];
};

const CRITERION_LABELS: Record<QuarterlyCriterionId, [string, string]> = {
  quality: ["Calidad del producto o servicio", "Product or service quality"],
  delivery: ["Cumplimiento de fechas de entrega", "On-time delivery"],
  specifications: ["Cumplimiento de especificaciones", "Specification compliance"],
  response: ["Atención y capacidad de respuesta", "Attention and responsiveness"],
  incidentHandling: ["Manejo de incidencias y reclamaciones", "Incident and claim handling"],
  price: ["Competitividad de precios", "Price competitiveness"],
  commercialTerms: ["Cumplimiento de condiciones comerciales", "Commercial terms compliance"],
  invoicing: ["Exactitud en facturación y documentación", "Invoice and document accuracy"],
  capacity: ["Disponibilidad y capacidad de suministro", "Availability and supply capacity"],
  compliance: ["Cumplimiento normativo, seguridad y políticas SBC", "Regulatory, safety and SBC policy compliance"],
};

const INCIDENT_TYPE_LABELS: Record<(typeof INCIDENT_TYPES)[number], [string, string]> = {
  DELIVERY_DELAY: ["Retraso en entrega", "Delivery delay"],
  WRONG_PRODUCT: ["Producto incorrecto", "Wrong product"],
  WRONG_QUANTITY: ["Cantidad incorrecta", "Wrong quantity"],
  DEFECTIVE_PRODUCT: ["Producto defectuoso", "Defective product"],
  LOW_QUALITY: ["Calidad inferior a lo solicitado", "Quality below requirements"],
  SPECIFICATION_BREACH: ["Incumplimiento de especificaciones", "Specification breach"],
  CONTRACT_BREACH: ["Incumplimiento contractual", "Contract breach"],
  PRICE_DIFFERENCE: ["Diferencia de precio", "Price difference"],
  INVOICE_ERROR: ["Facturación incorrecta", "Incorrect invoice"],
  INCOMPLETE_DOCUMENTS: ["Documentación incompleta", "Incomplete documentation"],
  NO_RESPONSE: ["Falta de respuesta", "No response"],
  POOR_SERVICE: ["Mala atención o comportamiento", "Poor service or conduct"],
  SAFETY_BREACH: ["Incumplimiento de normas de seguridad", "Safety violation"],
  WORK_DAMAGE: ["Daños durante trabajos", "Damage during work"],
  INCOMPLETE_DELIVERY: ["Entrega incompleta", "Incomplete delivery"],
  RECURRING_PROBLEM: ["Problemas recurrentes", "Recurring problems"],
  ETHICS_CONCERN: ["Posible incumplimiento ético o de integridad", "Possible ethics or integrity concern"],
  OTHER: ["Otro", "Other"],
};

const EVIDENCE_LABELS: Record<(typeof INCIDENT_EVIDENCE_TYPES)[number], [string, string]> = {
  PHOTOS: ["Fotografías", "Photos"],
  VIDEOS: ["Videos", "Videos"],
  EMAILS: ["Correos electrónicos", "Emails"],
  QUOTATION: ["Cotización", "Quotation"],
  PURCHASE_ORDER: ["Orden de Compra", "Purchase order"],
  INVOICE: ["Factura", "Invoice"],
  RECEIPT: ["Acta de recepción", "Receipt record"],
  MESSAGES: ["Conversaciones o mensajes", "Conversations or messages"],
  TECHNICAL_REPORT: ["Informe técnico", "Technical report"],
  OTHER: ["Otro", "Other"],
};

const CONSEQUENCE_LABELS: Record<(typeof INCIDENT_CONSEQUENCES)[number], [string, string]> = {
  OPERATIONAL_DELAY: ["Retraso operativo", "Operational delay"],
  REWORK: ["Reproceso", "Rework"],
  RETURN: ["Devolución de mercancía", "Goods return"],
  EMERGENCY_PURCHASE: ["Compra de emergencia", "Emergency purchase"],
  EXTRA_COST: ["Sobrecosto", "Extra cost"],
  CUSTOMER_IMPACT: ["Afectación al cliente", "Customer impact"],
  PROJECT_IMPACT: ["Afectación de proyecto", "Project impact"],
  PROPERTY_DAMAGE: ["Daños materiales", "Property damage"],
  SAFETY_RISK: ["Riesgo de seguridad", "Safety risk"],
  FINANCIAL_LOSS: ["Pérdida económica", "Financial loss"],
  OTHER: ["Otro", "Other"],
};

const FIRST_DECISION_LABELS: Record<(typeof FIRST_SERVICE_RECOMMENDATIONS)[number], [string, string]> = {
  RECURRENT: ["Incorporar como proveedor recurrente", "Add as recurring supplier"],
  OBSERVATION: ["Mantener en período de observación", "Keep under observation"],
  CORRECTIVE_ACTION: ["Solicitar acciones correctivas", "Require corrective actions"],
  SUSPEND: ["Suspender temporalmente", "Temporarily suspend"],
  NOT_RECOMMENDED: ["No recomendar para futuras contrataciones", "Do not recommend for future contracts"],
};

const QUARTERLY_DECISION_LABELS: Record<(typeof QUARTERLY_DECISIONS)[number], [string, string]> = {
  MAINTAIN_APPROVED: ["Mantener proveedor aprobado", "Keep supplier approved"],
  MAINTAIN_FOLLOW_UP: ["Mantener con seguimiento", "Keep under follow-up"],
  ACTION_PLAN: ["Solicitar plan de acción correctiva", "Require corrective action plan"],
  REDUCE_VOLUME: ["Reducir volumen de compras", "Reduce purchase volume"],
  SEARCH_REPLACEMENT: ["Iniciar búsqueda de proveedor sustituto", "Search for a replacement supplier"],
  SUSPEND: ["Suspender temporalmente", "Temporarily suspend"],
  DISABLE: ["Deshabilitar proveedor", "Disable supplier"],
};

const INCIDENT_DECISION_LABELS = [
  ["CLOSE", "Cerrar incidencia", "Close incident"],
  ["KEEP_OPEN", "Mantener abierta hasta corrección", "Keep open until corrected"],
  ["WARNING", "Emitir advertencia al proveedor", "Issue supplier warning"],
  ["ACTION_PLAN", "Solicitar plan formal de acción correctiva", "Request a formal corrective action plan"],
  ["PENALTY", "Aplicar penalidad contractual", "Apply contractual penalty"],
  ["SUSPEND", "Suspender nuevas compras temporalmente", "Temporarily suspend new purchases"],
  ["REEVALUATE", "Reevaluar al proveedor", "Re-evaluate supplier"],
  ["LEGAL", "Escalar al área Legal", "Escalate to Legal"],
  ["DISABLE", "Recomendar deshabilitación", "Recommend disabling"],
] as const;

const METRIC_LABELS: Record<string, [string, string]> = {
  onTimePercentage: ["Entregas realizadas a tiempo (%)", "On-time deliveries (%)"],
  ordersWithErrorsPercentage: ["Órdenes con errores (%)", "Orders with errors (%)"],
  complaints: ["Reclamaciones recibidas", "Claims received"],
  returns: ["Devoluciones", "Returns"],
  incidents: ["Incidencias registradas", "Incidents recorded"],
  criticalIncidents: ["Incidencias críticas", "Critical incidents"],
  incidentResponseHours: ["Tiempo promedio de respuesta a incidencias (horas)", "Average incident response time (hours)"],
  unagreedPriceVariations: ["Variaciones de precio no acordadas", "Unagreed price changes"],
};

function todayString(): string {
  return todayInSantoDomingo();
}

function makeFirstServiceForm(today: string): FirstServiceForm {
  return {
    area: "",
    productService: "",
    purchaseOrderNo: "",
    serviceDate: "",
    amount: "",
    evaluator: "",
    overallRating: "3",
    fulfillment: "YES",
    fulfillmentObservations: "",
    recommendAgain: "YES",
    improvementsRequired: "",
    strengths: "",
    improvementAspects: "",
    incidents: "",
    finalRecommendation: "RECURRENT",
    evaluatedBy: "",
    reviewedBy: "",
    evaluationDate: today,
  };
}

function makeQuarterlyForm(today: string): QuarterlyForm {
  return {
    category: "",
    productsServices: "",
    periodStart: "",
    periodEnd: "",
    orderCount: "",
    totalAmount: "",
    areas: "",
    criteria: Object.fromEntries(
      QUARTERLY_CRITERIA.map(({ id }) => [id, { score: "3", comments: "" }])
    ) as Record<QuarterlyCriterionId, CriterionInput>,
    metrics: {
      onTimePercentage: "",
      ordersWithErrorsPercentage: "",
      complaints: "",
      returns: "",
      incidents: "",
      criticalIncidents: "",
      incidentResponseHours: "",
      unagreedPriceVariations: "",
    },
    strengths: "",
    deficiencies: "",
    correctiveActions: "",
    improvementDeadline: "",
    decision: "MAINTAIN_APPROVED",
    additionalNotes: "",
    evaluatedBy: "",
    reviewedBy: "",
    evaluationDate: today,
  };
}

function makeIncidentForm(today: string): IncidentForm {
  return {
    area: "",
    incidentDate: "",
    reportDate: today,
    reportedBy: "",
    relatedOrder: "",
    productService: "",
    kind: "DELIVERY_DELAY",
    kindOther: "",
    description: "",
    agreedCondition: "",
    identifiedBreach: "",
    evidenceTypes: [],
    evidenceOther: "",
    impactLevel: "LOW",
    consequences: [],
    consequenceOther: "",
    estimatedImpact: "",
    estimatedImpactCurrency: "DOP",
    supplierNotified: false,
    supplierNotifiedAt: "",
    supplierResponse: "",
    responsibilityStatus: "",
    correctiveAction: "",
    commitmentDate: "",
    solutionStatus: "PENDING",
    internalDecision: "KEEP_OPEN",
    followUpResponsible: "",
    followUpDue: "",
    closedDate: "",
    closingComments: "",
  };
}

function averageServiceRating(service: LegacyServiceRow): number {
  const ratings = [
    service.quality,
    service.delivery,
    service.price,
    service.compliance,
    service.service,
  ].filter((value): value is number => typeof value === "number");
  return ratings.length
    ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length
    : 0;
}

function payloadValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(payloadValue).join(", ");
  if (typeof value === "object" && value !== null) {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}: ${payloadValue(item)}`)
      .join(" · ");
  }
  if (typeof value === "boolean") return value ? "Sí" : "No";
  return value == null || value === "" ? "—" : String(value);
}

function incidentTypeLabel(value: string | null, es: boolean): string {
  if (!value) return "—";
  const entry = INCIDENT_TYPES.find((kind) => kind === value);
  return entry ? INCIDENT_TYPE_LABELS[entry][es ? 0 : 1] : value;
}

export function SupplierPerformancePanel({
  registrationId,
  company,
  taxId,
  reference,
  canManage,
  canAssess,
}: {
  registrationId: string;
  company: string;
  taxId: string;
  reference: string | null;
  canManage: boolean;
  canAssess: boolean;
}) {
  const { lang } = useI18n();
  const es = lang === "es";
  const [panel, setPanel] = useState<PanelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formType, setFormType] = useState<FormType | null>(null);
  const [first, setFirst] = useState<FirstServiceForm>(() => makeFirstServiceForm(""));
  const [quarterly, setQuarterly] = useState<QuarterlyForm>(() => makeQuarterlyForm(""));
  const [incident, setIncident] = useState<IncidentForm>(() => makeIncidentForm(""));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [policyCounts, setPolicyCounts] = useState({ critical: 0, high: 0, medium: 0 });

  const copy = useMemo(
    () => ({
      title: es ? "Evaluación post integración e incidencias" : "Post-integration reviews and incidents",
      intro: es
        ? "Registre evaluaciones de primer servicio, evaluaciones trimestrales e incidencias en el historial del proveedor."
        : "Record first-service and quarterly reviews, plus incidents, in the supplier history.",
      profileSupplier: es ? "Proveedor" : "Supplier",
      profileTax: es ? "RNC / Identificación fiscal" : "Tax ID",
      profileReference: es ? "Referencia" : "Reference",
      first: es ? "Evaluación de primer servicio" : "First-service review",
      quarterly: es ? "Evaluación trimestral" : "Quarterly review",
      incident: es ? "Reporte de incidencia" : "Incident report",
      activate: es ? "Marcar como recurrente e iniciar recordatorios" : "Mark recurring and start reminders",
      due: es ? "Próxima evaluación trimestral" : "Next quarterly review",
      noDue: es ? "Sin seguimiento trimestral programado" : "No quarterly review scheduled",
      scheduleNote: es
        ? "Al elegir “Incorporar como proveedor recurrente”, la primera evaluación trimestral se programa tres meses después del primer servicio. Las evaluaciones siguientes se programan tres meses después del período evaluado."
        : "Choosing “Add as recurring supplier” schedules the first quarterly review three months after the first service. Later reviews are scheduled three months after the evaluated period.",
      history: es ? "Historial de evaluaciones" : "Review history",
      incidents: es ? "Historial de incidencias" : "Incident history",
      noReviews: es ? "Aún no hay evaluaciones post integración." : "No post-integration reviews yet.",
      noIncidents: es ? "Aún no hay incidencias registradas." : "No incidents recorded yet.",
      firstHelp: es
        ? "El proveedor y su identificación fiscal se toman de este perfil. Complete los datos del primer servicio."
        : "Supplier and tax identification are taken from this profile. Enter the first service details.",
      quarterlyHelp: es
        ? "Los diez criterios se ponderan automáticamente según el porcentaje indicado."
        : "The ten criteria are automatically weighted using the stated percentages.",
      save: es ? "Guardar en el perfil" : "Save to profile",
      cancel: es ? "Cancelar" : "Cancel",
      close: es ? "Cerrada" : "Closed",
      open: es ? "Abierta" : "Open",
      reviewSent: es ? "Evaluación guardada." : "Review saved.",
      incidentSent: es ? "Incidencia registrada." : "Incident recorded.",
      scheduleSet: es ? "Recordatorios trimestrales activados." : "Quarterly reminders activated.",
      approvalRequired: es
        ? "El registro de evaluaciones está disponible cuando el proveedor queda aprobado."
        : "Performance reviews are available once the supplier has been approved.",
      policyTitle: es ? "Seguimiento sugerido para el trimestre actual" : "Suggested follow-up for this quarter",
      criticalRule: es
        ? "Incidencia crítica: escalar inmediatamente a Gerencia de Compras y áreas correspondientes."
        : "Critical incident: escalate immediately to Purchasing Management and relevant teams.",
      highRule: es
        ? "Una incidencia alta requiere acción correctiva formal; dos o más ameritan evaluar suspensión temporal."
        : "One high-impact incident requires a formal corrective action; two or more warrant considering temporary suspension.",
      mediumRule: es
        ? "Dos o más incidencias medias requieren seguimiento."
        : "Two or more medium-impact incidents require follow-up.",
      loading: es ? "Cargando historial…" : "Loading history…",
      retry: es ? "No se pudo cargar el historial. Intente de nuevo." : "Could not load history. Try again.",
      required: es ? "Revise los campos indicados." : "Please review the indicated fields.",
      score: es ? "Puntuación ponderada" : "Weighted score",
      band: es ? "Clasificación" : "Classification",
      period: es ? "Período" : "Period",
      decision: es ? "Decisión" : "Decision",
      result: es ? "Resultado" : "Result",
      details: es ? "Ver detalles" : "View details",
      legacy: es ? "Evaluaciones de servicio anteriores" : "Earlier service evaluations",
      supplier: es ? "Proveedor" : "Supplier",
      tax: es ? "RNC / Identificación fiscal" : "Tax ID",
      firstRating: es ? "Evaluación general (1 = muy deficiente, 5 = excelente)" : "Overall rating (1 = very poor, 5 = excellent)",
      fulfillment: es ? "¿Cumplió satisfactoriamente con la primera contratación?" : "Did the supplier satisfactorily fulfill the first contract?",
      fulfillmentNotes: es ? "Observaciones" : "Observations",
      reuse: es ? "¿Se recomienda utilizar nuevamente?" : "Would you use this supplier again?",
      improvements: es ? "Mejoras requeridas" : "Required improvements",
      strengths: es ? "Principales fortalezas" : "Main strengths",
      improvementAspects: es ? "Aspectos que debe mejorar" : "Areas for improvement",
      incidentDetails: es ? "Incidencias durante la contratación" : "Incidents during the contract",
      finalRecommendation: es ? "Recomendación final" : "Final recommendation",
      evaluatedBy: es ? "Evaluado por" : "Evaluated by",
      reviewedBy: es ? "Aprobado / revisado por" : "Approved / reviewed by",
      evaluationDate: es ? "Fecha de evaluación" : "Evaluation date",
      category: es ? "Categoría del proveedor" : "Supplier category",
      productsServices: es ? "Productos / servicios suministrados" : "Products / services supplied",
      orderCount: es ? "Cantidad de órdenes / servicios" : "Number of orders / services",
      totalAmount: es ? "Monto total contratado" : "Total contracted amount",
      areas: es ? "Áreas usuarias (separe con comas)" : "User areas (comma-separated)",
      periodStart: es ? "Período desde" : "Period from",
      periodEnd: es ? "Período hasta" : "Period to",
      criteria: es ? "Criterios de evaluación" : "Evaluation criteria",
      metrics: es ? "Indicadores adicionales del trimestre" : "Additional quarterly indicators",
      deficiencies: es ? "Principales deficiencias" : "Main deficiencies",
      correctiveActions: es ? "Acciones correctivas requeridas" : "Required corrective actions",
      improvementDeadline: es ? "Fecha límite de mejoras" : "Improvement deadline",
      additionalNotes: es ? "Observaciones adicionales" : "Additional notes",
      area: es ? "Área solicitante" : "Requesting area",
      productService: es ? "Producto o servicio relacionado" : "Related product or service",
      purchaseOrderNo: es ? "Número de Orden de Compra" : "Purchase order number",
      serviceDate: es ? "Fecha del servicio o entrega" : "Service or delivery date",
      amount: es ? "Monto de la contratación" : "Contract amount",
      evaluator: es ? "Persona que completa la evaluación" : "Person completing the review",
      incidentDate: es ? "Fecha de la incidencia" : "Incident date",
      reportDate: es ? "Fecha de reporte" : "Report date",
      reportedBy: es ? "Persona que reporta" : "Reported by",
      relatedOrder: es ? "Orden de Compra / Ticket relacionado" : "Related purchase order / ticket",
      kind: es ? "Tipo de incidencia" : "Incident type",
      description: es ? "Describa detalladamente qué ocurrió" : "Describe what happened in detail",
      agreedCondition: es ? "Condición originalmente acordada" : "Originally agreed condition",
      identifiedBreach: es ? "Incumplimiento identificado" : "Identified breach",
      evidence: es ? "Evidencias" : "Evidence",
      otherDetail: es ? "Especifique" : "Specify",
      impactLevel: es ? "Nivel de impacto" : "Impact level",
      consequences: es ? "Consecuencias de la incidencia" : "Incident consequences",
      estimatedImpact: es ? "Monto estimado del impacto (RD$ / US$)" : "Estimated impact amount (DOP / USD)",
      currency: es ? "Moneda" : "Currency",
      supplierNotified: es ? "¿Se notificó al proveedor?" : "Was the supplier notified?",
      supplierNotifiedAt: es ? "Fecha de notificación" : "Notification date",
      supplierResponse: es ? "Respuesta recibida" : "Response received",
      responsibility: es ? "¿El proveedor asumió responsabilidad?" : "Did the supplier accept responsibility?",
      correctiveAction: es ? "Acción correctiva propuesta" : "Proposed corrective action",
      commitmentDate: es ? "Fecha compromiso" : "Commitment date",
      solutionStatus: es ? "¿La solución fue satisfactoria?" : "Was the solution satisfactory?",
      internalDecision: es ? "Decisión interna" : "Internal decision",
      followUpResponsible: es ? "Responsable del seguimiento" : "Follow-up owner",
      followUpDue: es ? "Fecha límite de seguimiento" : "Follow-up due date",
      closedDate: es ? "Fecha de cierre" : "Closure date",
      closingComments: es ? "Comentarios de cierre" : "Closing comments",
      recordIncident: es ? "Registrar incidencia" : "Record incident",
      yes: es ? "Sí" : "Yes",
      no: es ? "No" : "No",
      partially: es ? "Parcialmente" : "Partially",
      pending: es ? "Pendiente" : "Pending",
      levels: es
        ? ["Bajo", "Medio", "Alto", "Crítico"]
        : ["Low", "Medium", "High", "Critical"],
      bands: es
        ? ["Nivel A – Excelente", "Nivel B – Bueno", "Nivel C – Aceptable", "Nivel D – Deficiente", "Nivel E – Crítico"]
        : ["Level A – Excellent", "Level B – Good", "Level C – Acceptable", "Level D – Poor", "Level E – Critical"],
      percent: es ? "Porcentaje (%)" : "Percentage (%)",
      count: es ? "Cantidad" : "Count",
      hours: es ? "Horas" : "Hours",
    }),
    [es]
  );

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const response = await fetch(
        `/api/admin/internal-links?registrationId=${encodeURIComponent(registrationId)}`
      );
      if (!response.ok) {
        const details = (await response.json().catch(() => null)) as
          | {
              error?: string;
              message?: string;
              stage?: string;
              diagnosticCode?: string | null;
            }
          | null;
        const diagnostic = [
          details?.message || details?.error,
          details?.stage,
          details?.diagnosticCode,
        ]
          .filter(Boolean)
          .join(" · ");
        throw new Error(
          diagnostic || `HTTP ${response.status}`
        );
      }
      const result = (await response.json()) as PanelData;
      setPanel(result);
      setPolicyCounts(currentQuarterIncidentCounts(result.incidents ?? []));
      if (result.warnings?.length) {
        console.warn("Supplier performance panel warnings:", result.warnings);
      }
    } catch (error) {
      console.error("Could not load supplier performance panel:", error);
      setLoadError(error instanceof Error ? error.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }, [registrationId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const startForm = (type: FormType) => {
    const today = todayString();
    if (type === "FIRST_SERVICE") setFirst(makeFirstServiceForm(today));
    if (type === "QUARTERLY") setQuarterly(makeQuarterlyForm(today));
    if (type === "INCIDENT") setIncident(makeIncidentForm(today));
    setErrors({});
    setFormError(null);
    setNotice(null);
    setFormType(type);
  };

  const submitForm = async (url: string, body: Record<string, unknown>, success: string) => {
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = (await response.json().catch(() => null)) as
        | { error?: string; errors?: Record<string, string>; dueAt?: string }
        | null;
      if (!response.ok) {
        if (result?.errors) {
          setErrors(result.errors);
          setFormError(copy.required);
        } else if (result?.error === "first_service_already_recorded") {
          setFormError(es ? "La evaluación de primer servicio ya existe." : "A first-service review already exists.");
        } else if (result?.error === "supplier_not_recurrent") {
          setFormError(es ? "Registre primero la evaluación de primer servicio o active el seguimiento trimestral." : "Record the first-service review first or activate quarterly tracking.");
        } else {
          setFormError(es ? "No se pudo guardar. Intente de nuevo." : "Could not save. Try again.");
        }
        return false;
      }
      setFormType(null);
      setNotice(success);
      await load();
      return true;
    } catch {
      setFormError(es ? "No se pudo conectar con el servidor." : "Could not connect to the server.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveFirstService = () =>
    submitForm(
      "/api/admin/supplier-performance",
      { registrationId, reviewType: "FIRST_SERVICE", data: first },
      copy.reviewSent
    );
  const saveQuarterly = () =>
    submitForm(
      "/api/admin/supplier-performance",
      { registrationId, reviewType: "QUARTERLY", data: quarterly },
      copy.reviewSent
    );
  const saveIncident = () =>
    submitForm(
      "/api/admin/supplier-incidents",
      { registrationId, incident },
      copy.incidentSent
    );
  const activateSchedule = () => {
    void submitForm(
      "/api/admin/supplier-performance",
      { registrationId, reviewType: "ACTIVATE_RECURRENT" },
      copy.scheduleSet
    );
  };

  const firstServiceExists = Boolean(
    panel?.performanceReviews.some((review) => review.review_type === "FIRST_SERVICE") ||
      panel?.serviceEvaluations.length
  );
  const dueAt = panel?.registration.performance_review_due_at ?? null;
  const quarterlyScores = Object.fromEntries(
    QUARTERLY_CRITERIA.map(({ id }) => [id, Number(quarterly.criteria[id].score)])
  ) as Record<QuarterlyCriterionId, number>;
  const quarterlyComplete = QUARTERLY_CRITERIA.every(({ id }) => {
    const score = Number(quarterly.criteria[id].score);
    return Number.isInteger(score) && score >= 1 && score <= 5;
  });
  const weightedScore = quarterlyComplete
    ? calculateQuarterlyScore(quarterlyScores)
    : null;
  const quarterlyBand = weightedScore === null
    ? null
    : classifyQuarterlyScore(weightedScore);
  const label = (value: [string, string]) => value[es ? 0 : 1];
  const fieldError = (key: string) =>
    errors[key] ? copy.required : undefined;
  return (
    <section className="rounded-2xl border border-navy-800/10 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[15px] font-semibold text-navy-900">{copy.title}</h2>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-ink-muted">{copy.intro}</p>
        </div>
        {dueAt && (
          <Badge tone="blue">
            {copy.due}: {formatDate(dueAt, lang)}
          </Badge>
        )}
        {!dueAt && <span className="text-xs text-slate-500">{copy.noDue}</span>}
        {canManage && !canAssess && (
          <p className="mt-4 text-xs text-slate-500">{copy.approvalRequired}</p>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {copy.profileSupplier}: {company || "—"} · {copy.profileTax}: {taxId || "—"}
        {reference ? ` · ${copy.profileReference}: ${reference}` : ""}
      </p>
      <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-[11.5px] leading-relaxed text-sky-900">
        {copy.scheduleNote}
      </div>

      {notice && (
        <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="mt-4 text-sm text-ink-muted">{copy.loading}</p>
      ) : loadError ? (
        <div className="mt-4 space-y-2">
          <p role="alert" className="text-sm text-danger">{copy.retry}</p>
          <p className="text-xs text-slate-500">
            {es ? "Detalle" : "Detail"}: {loadError}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>{es ? "Reintentar" : "Retry"}</Button>
        </div>
      ) : (
        <>
          {canManage && canAssess && (
            <div className="mt-4 flex flex-wrap gap-2">
              {!firstServiceExists && (
                <Button size="sm" variant="secondary" onClick={() => startForm("FIRST_SERVICE")}>
                  + {copy.first}
                </Button>
              )}
              {(dueAt || firstServiceExists) && (
                <Button size="sm" variant="secondary" onClick={() => startForm("QUARTERLY")}>
                  + {copy.quarterly}
                </Button>
              )}
              {!dueAt && firstServiceExists && (
                <Button size="sm" variant="secondary" onClick={() => void activateSchedule()} disabled={saving}>
                  {saving ? (es ? "Guardando…" : "Saving…") : copy.activate}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => startForm("INCIDENT")}>
                + {copy.incident}
              </Button>
            </div>
          )}

          {formType && canManage && canAssess && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">
                    {formType === "FIRST_SERVICE" ? copy.first : formType === "QUARTERLY" ? copy.quarterly : copy.incident}
                  </h3>
                  {formType === "FIRST_SERVICE" && <p className="mt-1 text-xs text-slate-600">{copy.firstHelp}</p>}
                  {formType === "QUARTERLY" && <p className="mt-1 text-xs text-slate-600">{copy.quarterlyHelp}</p>}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setFormType(null)}>{copy.cancel}</Button>
              </div>

              {formType === "FIRST_SERVICE" && (
                <div className="space-y-4">
                  <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2">
                    <p className="text-sm"><strong>{copy.supplier}:</strong> {company || "—"}</p>
                    <p className="text-sm"><strong>{copy.tax}:</strong> {taxId || "—"}</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.area} required error={fieldError("area")}>
                      <Input value={first.area} onChange={(e) => setFirst({ ...first, area: e.target.value })} />
                    </Field>
                    <Field label={copy.productService} required error={fieldError("productService")}>
                      <Input value={first.productService} onChange={(e) => setFirst({ ...first, productService: e.target.value })} />
                    </Field>
                    <Field label={copy.purchaseOrderNo} required error={fieldError("purchaseOrderNo")}>
                      <Input value={first.purchaseOrderNo} onChange={(e) => setFirst({ ...first, purchaseOrderNo: e.target.value })} />
                    </Field>
                    <Field label={copy.serviceDate} required error={fieldError("serviceDate")}>
                      <Input type="date" value={first.serviceDate} onChange={(e) => setFirst({ ...first, serviceDate: e.target.value })} />
                    </Field>
                    <Field label={copy.amount} required error={fieldError("amount")}>
                      <Input type="number" min="0" step="0.01" value={first.amount} onChange={(e) => setFirst({ ...first, amount: e.target.value })} />
                    </Field>
                    <Field label={copy.evaluator} required error={fieldError("evaluator")}>
                      <Input value={first.evaluator} onChange={(e) => setFirst({ ...first, evaluator: e.target.value })} />
                    </Field>
                  </div>
                  <Field label={copy.firstRating} required error={fieldError("overallRating")}>
                    <Select value={first.overallRating} onChange={(e) => setFirst({ ...first, overallRating: e.target.value })}>
                      {[5, 4, 3, 2, 1].map((score) => (
                        <option key={score} value={score}>{score} – {es ? ["", "Muy deficiente / Incumplimiento", "Deficiente", "Aceptable", "Muy bueno", "Excelente"][score] : ["", "Very poor / breach", "Poor", "Acceptable", "Very good", "Excellent"][score]}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={copy.fulfillment} required error={fieldError("fulfillment")}>
                    <Select value={first.fulfillment} onChange={(e) => setFirst({ ...first, fulfillment: e.target.value })}>
                      {FIRST_SERVICE_FULFILLMENT.map((option) => (
                        <option key={option} value={option}>
                          {option === "YES" ? copy.yes : option === "NO" ? copy.no : es ? "Sí, con observaciones" : "Yes, with observations"}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {first.fulfillment === "OBSERVATIONS" && (
                    <Field label={copy.fulfillmentNotes} required error={fieldError("fulfillmentObservations")}>
                      <Textarea rows={2} value={first.fulfillmentObservations} onChange={(e) => setFirst({ ...first, fulfillmentObservations: e.target.value })} />
                    </Field>
                  )}
                  <Field label={copy.reuse} required error={fieldError("recommendAgain")}>
                    <Select value={first.recommendAgain} onChange={(e) => setFirst({ ...first, recommendAgain: e.target.value })}>
                      {FIRST_SERVICE_REUSE.map((option) => (
                        <option key={option} value={option}>
                          {option === "YES" ? copy.yes : option === "NO" ? copy.no : es ? "Sí, sujeto a mejoras" : "Yes, subject to improvements"}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {first.recommendAgain === "IMPROVEMENTS" && (
                    <Field label={copy.improvements} required error={fieldError("improvementsRequired")}>
                      <Textarea rows={2} value={first.improvementsRequired} onChange={(e) => setFirst({ ...first, improvementsRequired: e.target.value })} />
                    </Field>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.strengths} required error={fieldError("strengths")}>
                      <Textarea rows={2} value={first.strengths} onChange={(e) => setFirst({ ...first, strengths: e.target.value })} />
                    </Field>
                    <Field label={copy.improvementAspects} required error={fieldError("improvementAspects")}>
                      <Textarea rows={2} value={first.improvementAspects} onChange={(e) => setFirst({ ...first, improvementAspects: e.target.value })} />
                    </Field>
                  </div>
                  <Field label={copy.incidentDetails} required error={fieldError("incidents")}>
                    <Textarea rows={2} value={first.incidents} onChange={(e) => setFirst({ ...first, incidents: e.target.value })} />
                  </Field>
                  <Field label={copy.finalRecommendation} required error={fieldError("finalRecommendation")}>
                    <Select value={first.finalRecommendation} onChange={(e) => setFirst({ ...first, finalRecommendation: e.target.value })}>
                      {FIRST_SERVICE_RECOMMENDATIONS.map((option) => (
                        <option key={option} value={option}>{label(FIRST_DECISION_LABELS[option])}</option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label={copy.evaluatedBy} required error={fieldError("evaluatedBy")}>
                      <Input value={first.evaluatedBy} onChange={(e) => setFirst({ ...first, evaluatedBy: e.target.value })} />
                    </Field>
                    <Field label={copy.reviewedBy} required error={fieldError("reviewedBy")}>
                      <Input value={first.reviewedBy} onChange={(e) => setFirst({ ...first, reviewedBy: e.target.value })} />
                    </Field>
                    <Field label={copy.evaluationDate} required error={fieldError("evaluationDate")}>
                      <Input type="date" value={first.evaluationDate} onChange={(e) => setFirst({ ...first, evaluationDate: e.target.value })} />
                    </Field>
                  </div>
                </div>
              )}

              {formType === "QUARTERLY" && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.supplier}><Input value={company} readOnly /></Field>
                    <Field label={copy.tax}><Input value={taxId} readOnly /></Field>
                    <Field label={copy.category} required error={fieldError("category")}>
                      <Input value={quarterly.category} onChange={(e) => setQuarterly({ ...quarterly, category: e.target.value })} />
                    </Field>
                    <Field label={copy.productsServices} required error={fieldError("productsServices")}>
                      <Input value={quarterly.productsServices} onChange={(e) => setQuarterly({ ...quarterly, productsServices: e.target.value })} />
                    </Field>
                    <Field label={copy.periodStart} required error={fieldError("periodStart")}>
                      <Input type="date" value={quarterly.periodStart} onChange={(e) => setQuarterly({ ...quarterly, periodStart: e.target.value })} />
                    </Field>
                    <Field label={copy.periodEnd} required error={fieldError("periodEnd")}>
                      <Input type="date" value={quarterly.periodEnd} onChange={(e) => setQuarterly({ ...quarterly, periodEnd: e.target.value })} />
                    </Field>
                    <Field label={copy.orderCount} required error={fieldError("orderCount")}>
                      <Input type="number" min="0" step="1" value={quarterly.orderCount} onChange={(e) => setQuarterly({ ...quarterly, orderCount: e.target.value })} />
                    </Field>
                    <Field label={copy.totalAmount} required error={fieldError("totalAmount")}>
                      <Input type="number" min="0" step="0.01" value={quarterly.totalAmount} onChange={(e) => setQuarterly({ ...quarterly, totalAmount: e.target.value })} />
                    </Field>
                    <Field label={copy.areas} required error={fieldError("areas")} className="sm:col-span-2">
                      <Textarea rows={2} value={quarterly.areas} onChange={(e) => setQuarterly({ ...quarterly, areas: e.target.value })} />
                    </Field>
                  </div>
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-slate-800">{copy.criteria}</h4>
                    <div className="space-y-2">
                      {QUARTERLY_CRITERIA.map(({ id, weight }) => (
                        <div key={id} className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1.5fr)_90px_minmax(0,1fr)]">
                          <label className="text-sm font-medium text-slate-700">
                            {CRITERION_LABELS[id][es ? 0 : 1]} <span className="text-xs text-slate-500">({weight}%)</span>
                          </label>
                          <Field label={es ? "Puntuación (1-5)" : "Score (1-5)"} error={fieldError(`criteria.${id}.score`)}>
                            <Select
                              value={quarterly.criteria[id].score}
                              onChange={(e) => setQuarterly({
                                ...quarterly,
                                criteria: { ...quarterly.criteria, [id]: { ...quarterly.criteria[id], score: e.target.value } },
                              })}
                            >
                              {[5, 4, 3, 2, 1].map((score) => <option key={score} value={score}>{score}</option>)}
                            </Select>
                          </Field>
                          <Input
                            aria-label={`${CRITERION_LABELS[id][es ? 0 : 1]} ${es ? "comentario" : "comment"}`}
                            placeholder={es ? "Comentario" : "Comment"}
                            value={quarterly.criteria[id].comments}
                            onChange={(e) => setQuarterly({
                              ...quarterly,
                              criteria: { ...quarterly.criteria, [id]: { ...quarterly.criteria[id], comments: e.target.value } },
                            })}
                          />
                        </div>
                      ))}
                    </div>
                    {weightedScore !== null && quarterlyBand && (
                      <p className="mt-2 text-sm font-semibold text-navy-900">
                        {copy.score}: {weightedScore.toFixed(2)}% · {copy.band}: {copy.bands["ABCDE".indexOf(quarterlyBand)]}
                      </p>
                    )}
                  </div>
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-slate-800">{copy.metrics}</h4>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {Object.entries(METRIC_LABELS).map(([key, names]) => (
                        <Field key={key} label={names[es ? 0 : 1]} required error={fieldError(`metrics.${key}`)}>
                          <Input
                            type="number"
                            min="0"
                            max={key.includes("Percentage") ? "100" : undefined}
                            step={key === "incidentResponseHours" ? "0.1" : key.includes("Percentage") ? "0.1" : "1"}
                            value={quarterly.metrics[key]}
                            onChange={(e) => setQuarterly({ ...quarterly, metrics: { ...quarterly.metrics, [key]: e.target.value } })}
                          />
                        </Field>
                      ))}
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.strengths} required error={fieldError("strengths")}>
                      <Textarea rows={2} value={quarterly.strengths} onChange={(e) => setQuarterly({ ...quarterly, strengths: e.target.value })} />
                    </Field>
                    <Field label={copy.deficiencies} required error={fieldError("deficiencies")}>
                      <Textarea rows={2} value={quarterly.deficiencies} onChange={(e) => setQuarterly({ ...quarterly, deficiencies: e.target.value })} />
                    </Field>
                    <Field label={copy.correctiveActions} required error={fieldError("correctiveActions")}>
                      <Textarea rows={2} value={quarterly.correctiveActions} onChange={(e) => setQuarterly({ ...quarterly, correctiveActions: e.target.value })} />
                    </Field>
                    <Field label={copy.improvementDeadline}>
                      <Input type="date" value={quarterly.improvementDeadline} onChange={(e) => setQuarterly({ ...quarterly, improvementDeadline: e.target.value })} />
                    </Field>
                    <Field label={copy.decision} required error={fieldError("decision")}>
                      <Select value={quarterly.decision} onChange={(e) => setQuarterly({ ...quarterly, decision: e.target.value })}>
                        {QUARTERLY_DECISIONS.map((choice) => <option key={choice} value={choice}>{label(QUARTERLY_DECISION_LABELS[choice])}</option>)}
                      </Select>
                    </Field>
                    <Field label={copy.additionalNotes}>
                      <Textarea rows={2} value={quarterly.additionalNotes} onChange={(e) => setQuarterly({ ...quarterly, additionalNotes: e.target.value })} />
                    </Field>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label={copy.evaluatedBy} required error={fieldError("evaluatedBy")}>
                      <Input value={quarterly.evaluatedBy} onChange={(e) => setQuarterly({ ...quarterly, evaluatedBy: e.target.value })} />
                    </Field>
                    <Field label={copy.reviewedBy} required error={fieldError("reviewedBy")}>
                      <Input value={quarterly.reviewedBy} onChange={(e) => setQuarterly({ ...quarterly, reviewedBy: e.target.value })} />
                    </Field>
                    <Field label={copy.evaluationDate} required error={fieldError("evaluationDate")}>
                      <Input type="date" value={quarterly.evaluationDate} onChange={(e) => setQuarterly({ ...quarterly, evaluationDate: e.target.value })} />
                    </Field>
                  </div>
                </div>
              )}

              {formType === "INCIDENT" && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.area} required error={fieldError("area")}>
                      <Input value={incident.area} onChange={(e) => setIncident({ ...incident, area: e.target.value })} />
                    </Field>
                    <Field label={copy.reportedBy} required error={fieldError("reportedBy")}>
                      <Input value={incident.reportedBy} onChange={(e) => setIncident({ ...incident, reportedBy: e.target.value })} />
                    </Field>
                    <Field label={copy.incidentDate} required error={fieldError("incidentDate")}>
                      <Input type="date" value={incident.incidentDate} onChange={(e) => setIncident({ ...incident, incidentDate: e.target.value })} />
                    </Field>
                    <Field label={copy.reportDate} required error={fieldError("reportDate")}>
                      <Input type="date" value={incident.reportDate} onChange={(e) => setIncident({ ...incident, reportDate: e.target.value })} />
                    </Field>
                    <Field label={copy.relatedOrder} required error={fieldError("relatedOrder")}>
                      <Input value={incident.relatedOrder} onChange={(e) => setIncident({ ...incident, relatedOrder: e.target.value })} />
                    </Field>
                    <Field label={copy.productService} required error={fieldError("productService")}>
                      <Input value={incident.productService} onChange={(e) => setIncident({ ...incident, productService: e.target.value })} />
                    </Field>
                    <Field label={copy.kind} required error={fieldError("kind")}>
                      <Select value={incident.kind} onChange={(e) => setIncident({ ...incident, kind: e.target.value })}>
                        {INCIDENT_TYPES.map((kind) => <option key={kind} value={kind}>{INCIDENT_TYPE_LABELS[kind][es ? 0 : 1]}</option>)}
                      </Select>
                    </Field>
                    {incident.kind === "OTHER" && (
                      <Field label={es ? "Especifique el tipo" : "Specify incident type"} required error={fieldError("kindOther")}>
                        <Input value={incident.kindOther} onChange={(e) => setIncident({ ...incident, kindOther: e.target.value })} />
                      </Field>
                    )}
                  </div>
                  <Field label={copy.description} required error={fieldError("description")}>
                    <Textarea rows={3} value={incident.description} onChange={(e) => setIncident({ ...incident, description: e.target.value })} />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.agreedCondition} required error={fieldError("agreedCondition")}>
                      <Textarea rows={2} value={incident.agreedCondition} onChange={(e) => setIncident({ ...incident, agreedCondition: e.target.value })} />
                    </Field>
                    <Field label={copy.identifiedBreach} required error={fieldError("identifiedBreach")}>
                      <Textarea rows={2} value={incident.identifiedBreach} onChange={(e) => setIncident({ ...incident, identifiedBreach: e.target.value })} />
                    </Field>
                  </div>
                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">{copy.evidence}</p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {INCIDENT_EVIDENCE_TYPES.map((item) => (
                        <Checkbox
                          key={item}
                          label={EVIDENCE_LABELS[item][es ? 0 : 1]}
                          checked={incident.evidenceTypes.includes(item)}
                          onChange={(checked) => setIncident({
                            ...incident,
                            evidenceTypes: checked
                              ? [...incident.evidenceTypes, item]
                              : incident.evidenceTypes.filter((value) => value !== item),
                          })}
                        />
                      ))}
                    </div>
                    {incident.evidenceTypes.includes("OTHER") && (
                      <Field className="mt-2" label={copy.otherDetail} required error={fieldError("evidenceOther")}>
                        <Input value={incident.evidenceOther} onChange={(e) => setIncident({ ...incident, evidenceOther: e.target.value })} />
                      </Field>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.impactLevel} required error={fieldError("impactLevel")}>
                      <Select value={incident.impactLevel} onChange={(e) => setIncident({ ...incident, impactLevel: e.target.value })}>
                        {INCIDENT_IMPACTS.map((value, index) => <option key={value} value={value}>{copy.levels[index]}</option>)}
                      </Select>
                    </Field>
                    <Field label={copy.estimatedImpact}>
                      <Input type="number" min="0" step="0.01" value={incident.estimatedImpact} onChange={(e) => setIncident({ ...incident, estimatedImpact: e.target.value })} />
                    </Field>
                    <Field label={copy.currency} required={Boolean(incident.estimatedImpact)} error={fieldError("estimatedImpactCurrency")}>
                      <Select value={incident.estimatedImpactCurrency} onChange={(e) => setIncident({ ...incident, estimatedImpactCurrency: e.target.value })}>
                        <option value="DOP">RD$</option>
                        <option value="USD">US$</option>
                      </Select>
                    </Field>
                  </div>
                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">{copy.consequences}</p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {INCIDENT_CONSEQUENCES.map((item) => (
                        <Checkbox
                          key={item}
                          label={CONSEQUENCE_LABELS[item][es ? 0 : 1]}
                          checked={incident.consequences.includes(item)}
                          onChange={(checked) => setIncident({
                            ...incident,
                            consequences: checked
                              ? [...incident.consequences, item]
                              : incident.consequences.filter((value) => value !== item),
                          })}
                        />
                      ))}
                    </div>
                    {incident.consequences.includes("OTHER") && (
                      <Field className="mt-2" label={copy.otherDetail} required error={fieldError("consequenceOther")}>
                        <Input value={incident.consequenceOther} onChange={(e) => setIncident({ ...incident, consequenceOther: e.target.value })} />
                      </Field>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={copy.supplierNotified} required error={fieldError("supplierNotified")}>
                      <Select
                        value={String(incident.supplierNotified)}
                        onChange={(e) => setIncident({ ...incident, supplierNotified: e.target.value === "true" })}
                      >
                        <option value="false">{copy.no}</option>
                        <option value="true">{copy.yes}</option>
                      </Select>
                    </Field>
                    {incident.supplierNotified && (
                      <Field label={copy.supplierNotifiedAt} required error={fieldError("supplierNotifiedAt")}>
                        <Input type="date" value={incident.supplierNotifiedAt} onChange={(e) => setIncident({ ...incident, supplierNotifiedAt: e.target.value })} />
                      </Field>
                    )}
                    <Field label={copy.supplierResponse}>
                      <Textarea rows={2} value={incident.supplierResponse} onChange={(e) => setIncident({ ...incident, supplierResponse: e.target.value })} />
                    </Field>
                    <Field label={copy.responsibility}>
                      <Select value={incident.responsibilityStatus} onChange={(e) => setIncident({ ...incident, responsibilityStatus: e.target.value })}>
                        <option value="">—</option>
                        <option value="YES">{copy.yes}</option>
                        <option value="PARTIAL">{copy.partially}</option>
                        <option value="NO">{copy.no}</option>
                      </Select>
                    </Field>
                    <Field label={copy.correctiveAction}>
                      <Textarea rows={2} value={incident.correctiveAction} onChange={(e) => setIncident({ ...incident, correctiveAction: e.target.value })} />
                    </Field>
                    <Field label={copy.commitmentDate}>
                      <Input type="date" value={incident.commitmentDate} onChange={(e) => setIncident({ ...incident, commitmentDate: e.target.value })} />
                    </Field>
                    <Field label={copy.solutionStatus} required error={fieldError("solutionStatus")}>
                      <Select value={incident.solutionStatus} onChange={(e) => setIncident({ ...incident, solutionStatus: e.target.value })}>
                        <option value="YES">{copy.yes}</option>
                        <option value="PARTIAL">{copy.partially}</option>
                        <option value="NO">{copy.no}</option>
                        <option value="PENDING">{copy.pending}</option>
                      </Select>
                    </Field>
                    <Field label={copy.internalDecision} required error={fieldError("internalDecision")}>
                      <Select value={incident.internalDecision} onChange={(e) => setIncident({ ...incident, internalDecision: e.target.value })}>
                        {INCIDENT_DECISION_LABELS.map(([value, spanish, english]) => <option key={value} value={value}>{es ? spanish : english}</option>)}
                      </Select>
                    </Field>
                    <Field label={copy.followUpResponsible} required error={fieldError("followUpResponsible")}>
                      <Input value={incident.followUpResponsible} onChange={(e) => setIncident({ ...incident, followUpResponsible: e.target.value })} />
                    </Field>
                    <Field label={copy.followUpDue}>
                      <Input type="date" value={incident.followUpDue} onChange={(e) => setIncident({ ...incident, followUpDue: e.target.value })} />
                    </Field>
                    {incident.internalDecision === "CLOSE" && (
                      <Field label={copy.closedDate} required error={fieldError("closedDate")}>
                        <Input type="date" value={incident.closedDate} onChange={(e) => setIncident({ ...incident, closedDate: e.target.value })} />
                      </Field>
                    )}
                  </div>
                  <Field label={copy.closingComments}>
                    <Textarea rows={2} value={incident.closingComments} onChange={(e) => setIncident({ ...incident, closingComments: e.target.value })} />
                  </Field>
                </div>
              )}

              {formError && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
              <div className="mt-4 flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void (formType === "FIRST_SERVICE" ? saveFirstService() : formType === "QUARTERLY" ? saveQuarterly() : saveIncident())}
                  disabled={saving}
                >
                  {saving ? (es ? "Guardando…" : "Saving…") : formType === "INCIDENT" ? copy.recordIncident : copy.save}
                </Button>
              </div>
            </div>
          )}

          {policyCounts.critical > 0 || policyCounts.high > 0 || policyCounts.medium > 1 ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <h3 className="text-sm font-semibold text-amber-950">{copy.policyTitle}</h3>
              <ul className="mt-1 list-inside list-disc space-y-1 text-xs text-amber-900">
                {policyCounts.critical > 0 && <li>{copy.criticalRule} ({policyCounts.critical})</li>}
                {policyCounts.high > 0 && <li>{copy.highRule} ({policyCounts.high})</li>}
                {policyCounts.medium > 1 && <li>{copy.mediumRule} ({policyCounts.medium})</li>}
              </ul>
            </div>
          ) : null}

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{copy.history}</h3>
              {panel?.performanceReviews.length ? (
                <ul className="mt-2 space-y-2">
                  {panel.performanceReviews.map((review) => (
                    <li key={review.id} className="rounded-lg border border-slate-200 px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-800">
                            {review.review_type === "FIRST_SERVICE" ? copy.first : copy.quarterly}
                          </p>
                          <p className="text-xs text-slate-500">
                            {review.review_type === "FIRST_SERVICE"
                              ? formatDate(review.service_date ?? review.evaluated_at, lang)
                              : `${formatDate(review.period_start, lang)} – ${formatDate(review.period_end, lang)}`}
                          </p>
                        </div>
                        {review.review_type === "QUARTERLY" && review.weighted_score !== null && (
                          <Badge tone={review.classification === "A" || review.classification === "B" ? "green" : review.classification === "E" ? "red" : "amber"}>
                            {review.weighted_score}% · {review.classification}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {copy.decision}: {review.decision === "RECURRENT"
                          ? label(FIRST_DECISION_LABELS.RECURRENT)
                          : review.decision in FIRST_DECISION_LABELS
                            ? label(FIRST_DECISION_LABELS[review.decision as keyof typeof FIRST_DECISION_LABELS])
                            : review.decision in QUARTERLY_DECISION_LABELS
                              ? label(QUARTERLY_DECISION_LABELS[review.decision as keyof typeof QUARTERLY_DECISION_LABELS])
                              : review.decision}
                      </p>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-navy-700">{copy.details}</summary>
                        <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                          {Object.entries(review.payload ?? {}).map(([key, value]) => (
                            <p key={key} className="text-xs text-slate-600">
                              <span className="font-semibold">{key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}:</span> {payloadValue(value)}
                            </p>
                          ))}
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-500">{copy.noReviews}</p>
              )}
              {Boolean(panel?.serviceEvaluations.length) && (
                <div className="mt-4">
                  <p className="text-xs font-semibold text-slate-600">{copy.legacy}</p>
                  <ul className="mt-1 space-y-1">
                    {panel?.serviceEvaluations.map((service) => (
                      <li key={service.id} className="rounded-md bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
                        {service.area || "—"} · {formatDate(service.purchase_date ?? service.created_at, lang)} · {averageServiceRating(service).toFixed(1)} / 5 · {service.recommendation ?? "—"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{copy.incidents}</h3>
              {panel?.incidents.length ? (
                <ul className="mt-2 space-y-2">
                  {panel.incidents.map((item) => (
                    <li key={item.id} className="rounded-lg border border-slate-200 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-800">
                          {incidentTypeLabel(item.kind, es)} · {formatDate(item.incident_date, lang)}
                        </p>
                        <Badge tone={item.impact_level === "CRITICAL" ? "red" : item.impact_level === "HIGH" ? "amber" : item.impact_level === "MEDIUM" ? "blue" : "gray"}>
                          {item.impact_level ?? item.severity}
                        </Badge>
                      </div>
                      {item.description && <p className="mt-1 text-xs text-slate-600">{item.description}</p>}
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-navy-700">{copy.details}</summary>
                        <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                          <p className="text-xs text-slate-600">{copy.area}: {item.area ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.reportedBy}: {item.reported_by ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.relatedOrder}: {item.related_order ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.reportDate}: {formatDate(item.report_date, lang)}</p>
                          <p className="text-xs text-slate-600">{copy.agreedCondition}: {item.agreed_condition ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.identifiedBreach}: {item.identified_breach ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.evidence}: {item.evidence_types?.map((value) => INCIDENT_EVIDENCE_TYPES.find((type) => type === value) ? EVIDENCE_LABELS[value as (typeof INCIDENT_EVIDENCE_TYPES)[number]][es ? 0 : 1] : value).join(", ") || "—"} {item.evidence_other ? `(${item.evidence_other})` : ""}</p>
                          <p className="text-xs text-slate-600">{copy.consequences}: {item.consequences?.map((value) => INCIDENT_CONSEQUENCES.find((type) => type === value) ? CONSEQUENCE_LABELS[value as (typeof INCIDENT_CONSEQUENCES)[number]][es ? 0 : 1] : value).join(", ") || "—"} {item.consequence_other ? `(${item.consequence_other})` : ""}</p>
                          <p className="text-xs text-slate-600">{copy.estimatedImpact}: {item.estimated_impact ?? "—"} {item.estimated_impact_currency ?? ""}</p>
                          <p className="text-xs text-slate-600">{copy.supplierNotified}: {item.supplier_notified ? copy.yes : copy.no} · {formatDate(item.supplier_notified_at, lang)}</p>
                          <p className="text-xs text-slate-600">{copy.supplierResponse}: {item.supplier_response ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.responsibility}: {item.responsibility_status ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.correctiveAction}: {item.corrective_action ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.commitmentDate}: {formatDate(item.commitment_date, lang)}</p>
                          <p className="text-xs text-slate-600">{copy.solutionStatus}: {item.solution_status ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.internalDecision}: {INCIDENT_DECISION_LABELS.find(([value]) => value === item.internal_decision)?.[es ? 1 : 2] ?? item.recommended_action}</p>
                          <p className="text-xs text-slate-600">{copy.followUpResponsible}: {item.follow_up_responsible ?? "—"}</p>
                          <p className="text-xs text-slate-600">{copy.followUpDue}: {formatDate(item.follow_up_due, lang)}</p>
                          <p className="text-xs text-slate-600">{copy.closedDate}: {formatDate(item.closed_date, lang)}</p>
                          <p className="text-xs text-slate-600">{copy.closingComments}: {item.closing_comments ?? item.resolution_notes ?? "—"}</p>
                        </div>
                      </details>
                      {canManage && (
                        <ul className="mt-2">
                          <IncidentItem incident={item} onSaved={load} />
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-500">{copy.noIncidents}</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
