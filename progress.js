/**
 * Reglas de cumplimiento (MVP):
 * - Actividad "aplicable": dictamen distinto de "na" (N/A no cuenta en el denominador).
 * - Actividad "cumplida": dictamen === "aprobado" AND al menos un archivo de evidencia AND firma aceptada persistida.
 * - % módulo: cumplidas / aplicables * 100 (100 si aplicables === 0).
 * - % proyecto: mismas reglas agregando todas las actividades de todos los módulos.
 */

function isApplicable(dictamen) {
  return String(dictamen || "pendiente") !== "na";
}

function isCumplida(row) {
  const d = String(row.dictamen || "pendiente");
  const hasEvidence = Number(row.evidencia_count || 0) > 0;
  const hasFirma = Number(row.firma_aceptada || 0) === 1 && Boolean(row.firma_storage_path);
  return d === "aprobado" && hasEvidence && hasFirma;
}

function pctFromCounts(cumplidas, aplicables) {
  if (!aplicables || aplicables <= 0) return 100;
  return Math.round((cumplidas / aplicables) * 1000) / 10;
}

function aggregateActivities(rows) {
  let aplicables = 0;
  let cumplidas = 0;
  for (const r of rows) {
    if (!isApplicable(r.dictamen)) continue;
    aplicables += 1;
    if (isCumplida(r)) cumplidas += 1;
  }
  return { aplicables, cumplidas, pct: pctFromCounts(cumplidas, aplicables) };
}

module.exports = { isApplicable, isCumplida, pctFromCounts, aggregateActivities };
