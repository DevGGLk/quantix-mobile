import { MOTIVOS_PERMISO, motivoYObservaciones } from '../lib/motivosPermiso';

describe('lo que lee quien decide un permiso', () => {
  it('el motivo sale en palabras, con sus observaciones', () => {
    expect(motivoYObservaciones({ motivo: 'citacion_judicial', observaciones: 'Juzgado Quinto Civil, 12/01' })).toEqual({
      motivo: 'Citación judicial',
      observaciones: 'Juzgado Quinto Civil, 12/01',
    });
    for (const m of MOTIVOS_PERMISO) expect(motivoYObservaciones({ motivo: m.value }).motivo).toBe(m.corto);
  });
  it('sin motivo de la lista, el texto queda igual y no se repite', () => {
    expect(motivoYObservaciones({ motivo: 'Viaje familiar', observaciones: null })).toEqual({ motivo: 'Viaje familiar', observaciones: null });
    expect(motivoYObservaciones({})).toEqual({ motivo: null, observaciones: null });
  });
  it('quita las fechas técnicas que agrega Mi Portal, sin perder el texto ni las horas', () => {
    const dia = 'Detalle horario (referencia): 00:00 – 23:59 (inicio 2027-01-12T00:00:00-06:00, fin 2027-01-12T23:59:00-06:00).';
    const horas = 'Detalle horario (referencia): 08:00 – 11:00 (inicio 2027-01-12T08:00:00-06:00, fin 2027-01-12T11:00:00-06:00).';
    expect(motivoYObservaciones({ motivo: 'otro', observaciones: `Juzgado\n\n${dia}` }).observaciones).toBe('Juzgado');
    expect(motivoYObservaciones({ motivo: 'otro', observaciones: `Juzgado\n\n${horas}` }).observaciones).toBe('Juzgado\n\nDetalle horario (referencia): 08:00 – 11:00.');
    expect(motivoYObservaciones({ motivo: 'otro', observaciones: dia }).observaciones).toBeNull();
  });
});
