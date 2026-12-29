/**
 * Motivos del permiso con goce y su tope legal (Art. 73 CT; paternidad Art. 67 Cn.; citación judicial sin tope,
 * Art. 17 j CT). La base los valida. Misma lista que la web (lib/vacaciones/motivos-permiso.ts).
 */
export const MOTIVOS_PERMISO: { value: string; corto: string; label: string }[] = [
  { value: 'cita_medica', corto: 'Cita médica', label: 'Cita médica' },
  { value: 'duelo', corto: 'Fallecimiento de familiar', label: 'Fallecimiento de familiar (hasta 3 días hábiles)' },
  { value: 'matrimonio', corto: 'Matrimonio', label: 'Matrimonio (hasta 5 días hábiles)' },
  { value: 'paternidad', corto: 'Paternidad', label: 'Paternidad (hasta 5 días)' },
  { value: 'citacion_judicial', corto: 'Citación judicial', label: 'Citación judicial (el tiempo necesario)' },
  { value: 'otro', corto: 'Otro', label: 'Otro' },
];

/** La web agrega a las observaciones una línea con fechas en formato técnico: quien decide no la necesita. */
function sinDatosTecnicos(texto: string): string | null {
  const limpio = texto
    .replace(/\s*\(inicio \d{4}-\d\d-\d\dT\S+, fin \d{4}-\d\d-\d\dT\S+\)/g, '')
    .replace(/Detalle horario \(referencia\): 00:00 – 23:59\.?/g, '')
    .trim();
  return limpio || null;
}

/**
 * Lo que lee quien decide un permiso o unas vacaciones: el motivo en palabras y, si se eligió un motivo de la
 * lista, también las observaciones. Igual que `motivoYObservaciones` de la web.
 */
export function motivoYObservaciones(d: { motivo?: unknown; observaciones?: unknown }): {
  motivo: string | null;
  observaciones: string | null;
} {
  const motivo = d.motivo ? String(d.motivo) : '';
  return {
    motivo: motivo ? sinDatosTecnicos(MOTIVOS_PERMISO.find((m) => m.value === motivo)?.corto ?? motivo) : null,
    observaciones: d.observaciones ? sinDatosTecnicos(String(d.observaciones)) : null,
  };
}
