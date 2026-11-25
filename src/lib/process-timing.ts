export function elapsedSeconds(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
  now = Date.now()
): number | null {
  if (!startedAt) return null;
  const start = Date.parse(startedAt);
  const end = endedAt ? Date.parse(endedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / 1000));
}

export function averageSeconds(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function formatElapsedDuration(
  seconds: number | null,
  language: "es" | "en" = "es"
): string {
  if (seconds === null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return language === "en"
    ? `${days} d · ${hours} h · ${minutes} min`
    : `${days} d · ${hours} h · ${minutes} min`;
}
