/**
 * El saldo de vacaciones con que se paga un finiquito no cuadra con lo que da la ley y lo registrado
 * (31/12/2026). La base lo manda en el detalle solo cuando no cuadra; en finiquitos de antes no viene.
 * Mismo texto que la web (lib/offboarding/saldo-vacaciones-finiquito.ts).
 */
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const dias = (v: unknown): string => {
  const n = num(v);
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${Math.abs(n) === 1 ? 'día' : 'días'}`;
};

/** Lo que lee quien aprueba, o null si cuadra o no hay datos. */
export function textoSaldoVacaciones(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (s.caso !== 'faltan' && s.caso !== 'sobran') return null;
  const dif = dias(Math.abs(num(s.dias_diferencia)));
  const monto = Math.abs(num(s.monto_diferencia));
  const motivo = typeof s.motivo_advertencias === 'string' ? s.motivo_advertencias.trim() : '';
  return (
    `${s.caso === 'faltan' ? `Por explicar: ${dif}` : `El saldo tiene ${dif} de más`}` +
    `${monto > 0 ? ` (≈ C$ ${monto.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : ''}. ` +
    `La ley da ${dias(s.dias_ley)}, lo registrado como gozado o pagado suma ${dias(s.dias_registrados)} y el saldo es de ${dias(s.saldo)}. ` +
    `El finiquito paga ${dias(s.dias_pagados)}. ` +
    `RRHH explicó: ${motivo ? `«${motivo}»` : 'no escribió el motivo'}.`
  );
}
