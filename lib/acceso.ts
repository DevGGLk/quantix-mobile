/**
 * Qué puede hacer la persona en cada empresa, para decidir qué MOSTRAR en la app (F2c del plan de
 * accesos). Una sola fuente: la RPC `acceso_mio()`, la misma regla que la base y la web
 * (`useAcceso` en quantix-dashboard). Reemplaza a `profiles.role` para mostrar u ocultar pantallas.
 *
 * Lógica pura (sin React ni Supabase) para probarla con jest. La carga vive en AuthContext.
 * La base vuelve a revisar: esto solo evita mostrar una puerta que va a fallar (regla 1).
 */

/** Catálogo de módulos (igual que `PERMISSION_MODULES` de la web). */
export type ModuloAcceso =
  | 'dashboard'
  | 'company'
  | 'employees'
  | 'attendance'
  | 'schedules'
  | 'payroll'
  | 'academia'
  | 'documents'
  | 'recruitment'
  | 'time_off'
  | 'time_off_balance'
  | 'discipline'
  | 'tracking'
  | 'communications'
  | 'evaluations'
  | 'finances'
  | 'kpis'
  | 'audit'
  | 'reports'
  | 'settings'
  | 'health_safety'
  | 'maintenance'
  | 'checklists'
  | 'payroll_review'
  | 'time_off_propose';

export type NivelAcceso = 'read' | 'write';
type NivelGuardado = 'none' | NivelAcceso;

/** empresa → módulo → nivel */
export type NivelesPorEmpresa = Record<string, Partial<Record<ModuloAcceso, NivelGuardado>>>;

export type PuertaAcceso = { modulo: ModuloAcceso; nivel: NivelAcceso };

/** El «Centro de Mando» se abre con lectura en cualquiera de estos módulos de gestión. */
export const PUERTAS_PANEL_GERENCIAL: PuertaAcceso[] = [
  { modulo: 'attendance', nivel: 'read' },
  { modulo: 'time_off', nivel: 'read' },
  { modulo: 'tracking', nivel: 'read' },
  { modulo: 'discipline', nivel: 'read' },
  { modulo: 'communications', nivel: 'read' },
];

/** Nombres de los módulos tal como se ven en Configuración → Permisos por persona (web). */
const NOMBRE_MODULO: Partial<Record<ModuloAcceso, string>> = {
  attendance: 'Reloj / Asistencia',
  time_off: 'Vacaciones y Ausencias',
  tracking: 'Rastreo Operativo',
  discipline: 'Cumplimiento y Disciplina',
  communications: 'Comunicaciones',
};

const DONDE_SE_PIDE = 'Configuración → Permisos por persona';

const RANGO: Record<string, number> = { none: 0, read: 1, write: 2 };

export function nivelAlcanza(nivel: string | undefined, minimo: NivelAcceso): boolean {
  return (RANGO[nivel ?? 'none'] ?? 0) >= RANGO[minimo];
}

/** Lee la respuesta de `acceso_mio()` de forma defensiva: lo que no entiende, no da acceso. */
export function leerAccesoMio(data: unknown): NivelesPorEmpresa {
  const empresas = (data as { empresas?: unknown } | null)?.empresas;
  if (!empresas || typeof empresas !== 'object' || Array.isArray(empresas)) return {};
  const out: NivelesPorEmpresa = {};
  for (const [empresa, mapa] of Object.entries(empresas as Record<string, unknown>)) {
    if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) continue;
    const limpio: Partial<Record<ModuloAcceso, NivelGuardado>> = {};
    for (const [modulo, nivel] of Object.entries(mapa as Record<string, unknown>)) {
      if (nivel === 'none' || nivel === 'read' || nivel === 'write') {
        limpio[modulo as ModuloAcceso] = nivel;
      }
    }
    out[empresa] = limpio;
  }
  return out;
}

/** ¿Puede en esa empresa? Sin empresa no hay acceso (falla cerrado). */
export function puedeEn(
  niveles: NivelesPorEmpresa,
  modulo: ModuloAcceso,
  nivel: NivelAcceso,
  empresaId: string | null | undefined
): boolean {
  if (!empresaId) return false;
  return nivelAlcanza(niveles[empresaId]?.[modulo], nivel);
}

/** ¿Pasa por alguna de las puertas en esa empresa? */
export function puedeAlgunaEn(
  niveles: NivelesPorEmpresa,
  puertas: PuertaAcceso[],
  empresaId: string | null | undefined
): boolean {
  return puertas.some((p) => puedeEn(niveles, p.modulo, p.nivel, empresaId));
}

/** Texto para quien no tiene el permiso: nombra el permiso y dónde se pide (regla 1). */
export function mensajeSinAcceso(modulo: ModuloAcceso, nivel: NivelAcceso): string {
  const nombre = NOMBRE_MODULO[modulo] ?? modulo;
  const que = nivel === 'write' ? 'con edición' : 'al menos de lectura';
  return `Necesitas el permiso «${nombre}» ${que} en tu empresa. Pídele a un administrador que te lo dé en ${DONDE_SE_PIDE} (en la web).`;
}

/** Error de la base por permiso (RLS o falta de privilegio), para explicar en vez de mostrar el código. */
export function esRechazoPorPermiso(e: unknown): boolean {
  const err = e as { code?: unknown; message?: unknown } | null;
  if (err?.code === '42501') return true;
  return typeof err?.message === 'string' && /row-level security/i.test(err.message);
}
