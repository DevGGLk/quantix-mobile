import { textoSaldoVacaciones } from '../lib/saldoVacacionesFiniquito';

describe('saldo de vacaciones que no cuadra en un finiquito', () => {
  const base = { caso: 'faltan', dias_ley: 19, dias_registrados: 0, saldo: 4.78, dias_pagados: 4.78, dias_diferencia: 14.22, monto_diferencia: 3090.29 };

  it('dice los días, el monto, la cuenta y lo que explicó RRHH', () => {
    expect(textoSaldoVacaciones({ ...base, motivo_advertencias: ' Gozó 14 días en 2025 ' })).toBe(
      'Por explicar: 14.22 días (≈ C$ 3,090.29). La ley da 19 días, lo registrado como gozado o pagado suma 0 días y el saldo es de 4.78 días. El finiquito paga 4.78 días. RRHH explicó: «Gozó 14 días en 2025».',
    );
  });

  it('saldo mayor que la ley, sin motivo escrito y con los números como texto', () => {
    const t = textoSaldoVacaciones({ caso: 'sobran', dias_ley: '14.17', saldo: '34.16', dias_pagados: '14.17', dias_registrados: '1', dias_diferencia: '18.99' });
    expect(t).toContain('El saldo tiene 18.99 días de más. La ley da 14.17 días');
    expect(t).toContain('suma 1 día y');
    expect(t).toContain('no escribió el motivo');
  });

  it('si cuadra o es un finiquito de antes, no dice nada', () => {
    for (const x of [undefined, null, 'x', [], {}, { ...base, caso: 'cuadra' }]) expect(textoSaldoVacaciones(x)).toBeNull();
  });
});
