import {
  PUERTAS_PANEL_GERENCIAL,
  esRechazoPorPermiso,
  leerAccesoMio,
  mensajeSinAcceso,
  nivelAlcanza,
  puedeAlgunaEn,
  puedeEn,
} from '../lib/acceso';

const respuesta = {
  empresas: {
    e1: { tracking: 'read', communications: 'write', basura: 'admin' },
    e2: { tracking: 'none', discipline: 'write' },
    roto: 'no es un mapa',
  },
};

describe('acceso de la app (acceso_mio)', () => {
  it('lee acceso_mio de forma defensiva', () => {
    expect(leerAccesoMio(respuesta)).toEqual({
      e1: { tracking: 'read', communications: 'write' },
      e2: { tracking: 'none', discipline: 'write' },
    });
    expect(leerAccesoMio(null)).toEqual({});
    expect(leerAccesoMio(undefined)).toEqual({});
    expect(leerAccesoMio({ empresas: 'x' })).toEqual({});
    expect(leerAccesoMio({ empresas: [] })).toEqual({});
  });

  it('nivelAlcanza: edición incluye lectura; none y desconocido no alcanzan', () => {
    expect(nivelAlcanza('write', 'read')).toBe(true);
    expect(nivelAlcanza('read', 'write')).toBe(false);
    expect(nivelAlcanza('none', 'read')).toBe(false);
    expect(nivelAlcanza(undefined, 'read')).toBe(false);
    expect(nivelAlcanza('admin', 'read')).toBe(false);
  });

  it('mira solo la empresa pedida y falla cerrado sin empresa', () => {
    const n = leerAccesoMio(respuesta);
    expect(puedeEn(n, 'communications', 'write', 'e1')).toBe(true);
    expect(puedeEn(n, 'tracking', 'read', 'e2')).toBe(false);
    expect(puedeEn(n, 'discipline', 'write', 'e1')).toBe(false);
    expect(puedeEn(n, 'tracking', 'read', null)).toBe(false);
    expect(puedeEn(n, 'tracking', 'read', 'otra')).toBe(false);
    // Si la RPC no existe o falla, AuthContext deja {}: ninguna pantalla de gestión.
    expect(puedeEn({}, 'tracking', 'read', 'e1')).toBe(false);
  });

  it('Centro de Mando: basta lectura en un módulo de gestión', () => {
    const n = leerAccesoMio(respuesta);
    expect(puedeAlgunaEn(n, PUERTAS_PANEL_GERENCIAL, 'e1')).toBe(true);
    expect(puedeAlgunaEn(n, PUERTAS_PANEL_GERENCIAL, 'e2')).toBe(true);
    expect(puedeAlgunaEn(leerAccesoMio({ empresas: { e3: { payroll: 'write', academia: 'read' } } }), PUERTAS_PANEL_GERENCIAL, 'e3')).toBe(false);
    expect(puedeAlgunaEn({}, PUERTAS_PANEL_GERENCIAL, 'e1')).toBe(false);
  });

  it('el aviso nombra el permiso y dónde se pide', () => {
    const m = mensajeSinAcceso('communications', 'write');
    expect(m).toContain('«Comunicaciones» con edición');
    expect(m).toContain('Configuración → Permisos por persona');
  });

  it('reconoce el rechazo por permiso de la base', () => {
    expect(esRechazoPorPermiso({ code: '42501', message: 'x' })).toBe(true);
    expect(esRechazoPorPermiso({ message: 'new row violates row-level security policy for table "x"' })).toBe(true);
    expect(esRechazoPorPermiso({ code: '23505', message: 'duplicate key' })).toBe(false);
    expect(esRechazoPorPermiso(null)).toBe(false);
  });
});
