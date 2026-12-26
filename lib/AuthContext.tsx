import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import type { PostgrestError, Session } from '@supabase/supabase-js';

import { supabase } from './supabase';
import { hasOperativeEmployeeRecord } from './api';
import {
  leerAccesoMio,
  puedeAlgunaEn,
  puedeEn,
  type ModuloAcceso,
  type NivelAcceso,
  type NivelesPorEmpresa,
  type PuertaAcceso,
} from './acceso';
import {
  ESPERA_RED_MS,
  borrarIdentidad,
  conTope,
  guardarIdentidad,
  leerIdentidad,
  leerSesionGuardada,
} from './sinConexion';

/** Evita sesiones colgadas si la red o PostgREST no responden. */
const PROFILE_FETCH_TIMEOUT_MS = 20_000;

function withTimeout<T>(promiseLike: PromiseLike<T>, ms: number, label: string): Promise<T> {
  const promise = Promise.resolve(promiseLike);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`[AuthContext] Timeout ${label} (${ms}ms)`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * `role` ya no decide qué pantallas se ven (eso es `puede`, con acceso_mio). Queda solo para el
 * filtro por sucursal del Centro de Mando, que sigue la RLS por rol hasta F3/F6.
 */
const PROFILE_COLUMNS =
  'id, email, first_name, last_name, role, holding_id, company_id';

const SIN_CONEXION_MSG =
  'Sin conexión: ves tus últimos datos guardados. Puedes marcar tu entrada; se guarda con la hora en que la marques y se envía sola cuando vuelva el internet.';
/** Con datos guardados en pantalla, cada cuánto se vuelve a intentar cargar los de verdad. */
const REINTENTO_DATOS_MS = 30_000;

type AccesoCargado = { niveles: NivelesPorEmpresa; error: string | null };

const ACCESO_ERROR_MSG =
  'No pudimos cargar tus permisos, así que las pantallas de gestión no se muestran. Desliza hacia abajo para reintentar; si sigue igual, revisa tu conexión.';

/**
 * Permisos por empresa desde `acceso_mio()`. Si la RPC no existe o falla, falla cerrado: sin
 * pantallas de gestión; lo propio (marcar, Mi portal) no depende de esto.
 */
async function cargarAccesoMio(): Promise<AccesoCargado> {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('acceso_mio'),
      PROFILE_FETCH_TIMEOUT_MS,
      'acceso_mio'
    );
    if (error) {
      console.warn('[AuthContext] acceso_mio falló; sin pantallas de gestión.', {
        code: error.code,
        message: error.message,
      });
      return { niveles: {}, error: ACCESO_ERROR_MSG };
    }
    return { niveles: leerAccesoMio(data), error: null };
  } catch (e) {
    console.warn('[AuthContext] acceso_mio sin respuesta; sin pantallas de gestión.', {
      message: e instanceof Error ? e.message : String(e),
    });
    return { niveles: {}, error: ACCESO_ERROR_MSG };
  }
}

// F5b del plan de accesos: sin salario ni cédula. Son «Datos sensibles» y la base va a cerrar esas
// columnas; quien los necesita (Planilla) los pide con datos_sensibles_de, que deja ver lo propio.
const EMPLOYEE_COLUMNS =
  'id, user_id, company_id, branch_id, department_id, job_title_id, first_name, last_name, hire_date, employee_code, employment_status, created_at, onboarding_completed, is_gps_tracking_enabled, requires_live_tracking, gps_refresh_rate_seconds';

/** Códigos PostgREST/Postgres frecuentes al depurar RLS y `.single()`. */
function describeSupabaseErrorCode(code: string | undefined): string | undefined {
  if (!code) return undefined;
  if (code === 'PGRST116') {
    return 'Sin filas para .single() / recurso anidado vacío (no siempre es RLS con maybeSingle).';
  }
  if (code === '42501') {
    return 'Permiso denegado en Postgres (suele ser RLS o privilegios de rol).';
  }
  if (code.startsWith('PGRST')) {
    return 'Error PostgREST; revisar embed, RLS o contrato de API.';
  }
  return undefined;
}

function logProfileFetchFailure(
  stage: string,
  uid: string,
  err: PostgrestError | Error | null,
  extra?: Record<string, unknown>
) {
  if (!err) return;
  if ('code' in err && 'message' in err && typeof (err as PostgrestError).code === 'string') {
    const pe = err as PostgrestError;
    const codeHint = describeSupabaseErrorCode(pe.code);
    console.error('[AuthContext] Fallo fetch perfiles / expediente (Supabase)', {
      stage,
      uid,
      message: pe.message,
      code: pe.code,
      codeInterpretation: codeHint,
      details: pe.details,
      hint: pe.hint,
      ...extra,
    });
    return;
  }
  console.error('[AuthContext] Fallo fetch perfiles / expediente (red u otro)', {
    stage,
    uid,
    message: err instanceof Error ? err.message : String(err),
    ...extra,
  });
}

function normalizeEmbeddedEmployees(raw: unknown): Record<string, unknown>[] {
  if (raw == null) return [];
  if (Array.isArray(raw)) return raw as Record<string, unknown>[];
  return [raw as Record<string, unknown>];
}

function mapProfileRow(row: Record<string, unknown>, uid: string): ProfileRecord {
  return {
    id: String(row.id ?? uid),
    email: (row.email as string | null) ?? null,
    first_name:
      row.first_name != null && String(row.first_name).trim() !== ''
        ? String(row.first_name).trim()
        : null,
    last_name:
      row.last_name != null && String(row.last_name).trim() !== ''
        ? String(row.last_name).trim()
        : null,
    role: (row.role as string | null) ?? null,
    holding_id: (row.holding_id as string | null) ?? null,
    company_id: (row.company_id as string | null) ?? null,
  };
}

function parseGpsRefreshSeconds(raw: unknown): number | null {
  const g = raw;
  if (typeof g === 'number' && Number.isFinite(g)) return g;
  if (g != null) {
    const n = Number(g);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function mergeEmployeeRealtimePatch(
  prev: EmployeeRecord,
  nr: Record<string, unknown>
): EmployeeRecord {
  const next = { ...prev };
  if (typeof nr.onboarding_completed === 'boolean') {
    next.onboarding_completed = nr.onboarding_completed;
  }
  if (typeof nr.is_gps_tracking_enabled === 'boolean') {
    next.is_gps_tracking_enabled = nr.is_gps_tracking_enabled;
  }
  if (typeof nr.requires_live_tracking === 'boolean') {
    next.requires_live_tracking = nr.requires_live_tracking;
  }
  if (
    typeof nr.gps_refresh_rate_seconds === 'number' &&
    Number.isFinite(nr.gps_refresh_rate_seconds) &&
    nr.gps_refresh_rate_seconds >= 1
  ) {
    next.gps_refresh_rate_seconds = nr.gps_refresh_rate_seconds;
  }
  return next;
}

function pickEmployeeRow(
  rows: Record<string, unknown>[],
  uid: string,
  profileCompanyId: string | null | undefined
): Record<string, unknown> | null {
  const scoped =
    profileCompanyId && String(profileCompanyId).length > 0
      ? rows.filter((r) => String(r.company_id ?? '') === profileCompanyId)
      : rows;
  const pool = scoped.length > 0 ? scoped : rows;
  const active =
    pool.find((r) => String(r.employment_status ?? 'active').toLowerCase() === 'active') ??
    pool[0] ??
    null;
  return active;
}

function mapEmployeeRow(pick: Record<string, unknown>, uid: string): EmployeeRecord {
  return {
    id: String(pick.id ?? ''),
    user_id: String(pick.user_id ?? uid),
    company_id: (pick.company_id as string | null) ?? null,
    branch_id: (pick.branch_id as string | null) ?? null,
    department_id: (pick.department_id as string | null) ?? null,
    job_title_id: (pick.job_title_id as string | null) ?? null,
    first_name: (pick.first_name as string | null) ?? null,
    last_name: (pick.last_name as string | null) ?? null,
    employee_code:
      pick.employee_code != null && String(pick.employee_code).trim() !== ''
        ? String(pick.employee_code).trim()
        : null,
    hire_date:
      pick.hire_date != null && String(pick.hire_date).trim() !== ''
        ? String(pick.hire_date as string)
        : null,
    created_at: pick.created_at != null ? String(pick.created_at as string) : null,
    onboarding_completed:
      typeof pick.onboarding_completed === 'boolean' ? pick.onboarding_completed : null,
    is_gps_tracking_enabled:
      typeof pick.is_gps_tracking_enabled === 'boolean' ? pick.is_gps_tracking_enabled : null,
    requires_live_tracking:
      typeof pick.requires_live_tracking === 'boolean' ? pick.requires_live_tracking : null,
    gps_refresh_rate_seconds: parseGpsRefreshSeconds(pick.gps_refresh_rate_seconds),
  };
}

export type ProfileRecord = {
  id: string;
  email: string | null;
  /** Nombre en `profiles` (fuente principal en Mi Portal / auth). */
  first_name: string | null;
  last_name: string | null;
  /** Rol de usuario. No lo uses para mostrar u ocultar: para eso está `puede` (permisos). */
  role: string | null;
  holding_id: string | null;
  /** Empresa del perfil (auth); se usa para elegir expediente si hay varios `employees`. */
  company_id: string | null;
};

/** Expediente RRHH: `id` = `employees.id` (operativo). `user_id` enlaza a `profiles` / auth. */
export type EmployeeRecord = {
  id: string;
  user_id: string;
  company_id: string | null;
  branch_id: string | null;
  department_id: string | null;
  job_title_id: string | null;
  first_name: string | null;
  last_name: string | null;
  /** Código interno de empleado si existe en BD. */
  employee_code: string | null;
  /** Fecha contractual de ingreso (`employees.hire_date`), si existe en BD. */
  hire_date: string | null;
  /** Alta del expediente en sistema (ISO); útil si aún no existe `hire_date` en BD. */
  created_at: string | null;
  /** Inducción operativa completada (columna en `employees`). */
  onboarding_completed?: boolean | null;
  /** Consentimiento de telemetría GPS (`employees`). */
  is_gps_tracking_enabled?: boolean | null;
  /** Política de rastreo en vivo (`employees`). */
  requires_live_tracking?: boolean | null;
  /** Intervalo sugerido entre pings GPS (segundos), `employees`. */
  gps_refresh_rate_seconds?: number | null;
};

/** Valores devueltos por `refresh` / `refreshProfile` tras sincronizar con Supabase (útil p. ej. pull-to-refresh). */
export type AuthRecordsSnapshot = {
  profile: ProfileRecord | null;
  employee: EmployeeRecord | null;
};

export type AuthContextValue = {
  session: Session | null;
  isLoading: boolean;
  /** Perfil de aplicación (`profiles`). Alias explícito: `authProfile`. */
  profile: ProfileRecord | null;
  /** Expediente RRHH (`employees`). Alias explícito: `employeeRecord`. */
  employee: EmployeeRecord | null;
  authProfile: ProfileRecord | null;
  employeeRecord: EmployeeRecord | null;
  /**
   * Hay expediente operativo (`employees` con id) para el usuario actual.
   * Falso para administración/auditoría sin fila en `employees`: no aplica inducción ni GPS laboral.
   */
  isOperativeEmployee: boolean;
  /**
   * Mensaje si falla la carga de `profiles` y/o `employees` (red, RLS, etc.).
   * `null` cuando la sesión no aplica o la última recarga fue correcta.
   */
  recordsError: string | null;
  /** Nivel de cada módulo en cada empresa del alcance (`acceso_mio()`); `{}` si falló. */
  niveles: NivelesPorEmpresa;
  /**
   * ¿Puede ver (`read`) o cambiar (`write`) ese módulo? Sin `empresaId`, en la empresa del
   * expediente (o la del perfil si no tiene). Falla cerrado mientras carga o si la RPC falló.
   */
  puede: (modulo: ModuloAcceso, nivel: NivelAcceso, empresaId?: string | null) => boolean;
  /** Igual que `puede`, pero basta una de las puertas. */
  puedeAlguna: (puertas: PuertaAcceso[], empresaId?: string | null) => boolean;
  /** `acceso_mio` ya respondió en esta sesión (bien o mal). Antes de eso `puede` da false. */
  accesoListo: boolean;
  /** Mensaje si no se pudieron cargar los permisos (con qué hacer); `null` si cargaron. */
  accesoError: string | null;
  refresh: () => Promise<AuthRecordsSnapshot | null>;
  /** Igual que `refresh`: vuelve a cargar `profiles`, `employees` y los permisos. */
  refreshProfile: () => Promise<AuthRecordsSnapshot | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider />');
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const authDebugSigRef = useRef<string>('');

  const [session, setSession] = useState<Session | null>(null);
  const [isSessionLoading, setIsSessionLoading] = useState(true);

  const [isRecordsLoading, setIsRecordsLoading] = useState(false);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [employee, setEmployee] = useState<EmployeeRecord | null>(null);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [niveles, setNiveles] = useState<NivelesPorEmpresa>({});
  const [accesoError, setAccesoError] = useState<string | null>(null);
  /** Ya respondió acceso_mio (bien o mal) para esta sesión; al recargar se conserva lo anterior. */
  const [accesoListo, setAccesoListo] = useState(false);
  /** Solo vale la última carga de permisos (evita que una respuesta vieja pise a la nueva). */
  const accesoSeqRef = useRef(0);
  /** Lo que se ve salió del teléfono (abrió sin internet): se vuelve a cargar solo, sin tapar la pantalla. */
  const [conDatosGuardados, setConDatosGuardados] = useState(false);
  const conDatosGuardadosRef = useRef(false);
  /** Solo vale la última carga de perfil y expediente. */
  const cargaSeqRef = useRef(0);
  const cargandoRef = useRef(false);

  const marcarDatosGuardados = useCallback((si: boolean) => {
    conDatosGuardadosRef.current = si;
    setConDatosGuardados(si);
  }, []);

  const recargarAcceso = useCallback(() => {
    const seq = ++accesoSeqRef.current;
    void cargarAccesoMio().then((a) => {
      if (seq !== accesoSeqRef.current) return;
      setNiveles(a.niveles);
      setAccesoError(a.error);
      setAccesoListo(true);
    });
  }, []);

  useEffect(() => {
    let isMounted = true;
    void (async () => {
      // Con la sesión vencida, getSession la renueva; sin internet insiste 30 s y contesta «sin sesión».
      // Eso no es haber cerrado sesión: se entra con la guardada, que se renueva al volver la red.
      const r = await conTope(
        supabase.auth.getSession().catch((error: unknown) => ({ data: { session: null }, error })),
        ESPERA_RED_MS,
        null
      );
      const current = r?.data.session ?? (r && !r.error ? null : await leerSesionGuardada());
      if (!isMounted) return;
      setSession((prev) => prev ?? current);
      setIsSessionLoading(false);
    })();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      // Al arrancar sin internet llega vacía aunque la persona no haya cerrado sesión: decide el efecto de arriba.
      if (event === 'INITIAL_SESSION' && !newSession) return;
      setSession(newSession ?? null);
      if (event === 'SIGNED_OUT') void borrarIdentidad();
    });
    return () => subscription.unsubscribe();
  }, []);

  /** Nombre en `profiles` (identidad). */
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;

    const channel = supabase
      .channel(`mobile-profile-names-${uid}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` },
        (payload) => {
          const nr = payload.new as Record<string, unknown>;
          setProfile((prev) => {
            if (!prev || prev.id !== uid) return prev;
            const next = { ...prev };
            if (typeof nr.first_name === 'string') {
              const t = nr.first_name.trim();
              next.first_name = t.length > 0 ? t : null;
            }
            if (typeof nr.last_name === 'string') {
              const t = nr.last_name.trim();
              next.last_name = t.length > 0 ? t : null;
            }
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  /** Inducción / GPS leen desde `employees` (expediente). */
  useEffect(() => {
    const uid = session?.user?.id;
    const eid = employee?.id ?? null;
    if (!uid || !eid) return;

    const channel = supabase
      .channel(`mobile-employee-op-${eid}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'employees', filter: `id=eq.${eid}` },
        (payload) => {
          const nr = payload.new as Record<string, unknown>;
          setEmployee((prev) => {
            if (!prev || prev.id !== eid) return prev;
            return mergeEmployeeRealtimePatch(prev, nr);
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id, employee?.id]);

  const refresh = useCallback(async (): Promise<AuthRecordsSnapshot | null> => {
    const uid = session?.user?.id ?? null;
    const seq = ++cargaSeqRef.current;
    if (!uid) {
      setProfile(null);
      setEmployee(null);
      setRecordsError(null);
      marcarDatosGuardados(false);
      accesoSeqRef.current += 1;
      setNiveles({});
      setAccesoError(null);
      setAccesoListo(false);
      return { profile: null, employee: null };
    }

    // Permisos aparte: no frenan la carga de la app ni el marcaje (`puede` da false mientras tanto).
    recargarAcceso();
    cargandoRef.current = true;
    // Si ya se ven los datos guardados, se cargan los nuevos por detrás: tapar la pantalla cortaría una marca.
    if (!conDatosGuardadosRef.current) setIsRecordsLoading(true);

    let contesto = false;
    /** Pone los datos de la última carga correcta. Null si en este teléfono no hay de esta persona. */
    const usarGuardados = async (soloSiNoContesto = false): Promise<AuthRecordsSnapshot | null> => {
      const g = await leerIdentidad<AuthRecordsSnapshot>(uid);
      if (!g?.profile || seq !== cargaSeqRef.current || (soloSiNoContesto && contesto)) return null;
      if (!conDatosGuardadosRef.current) {
        setProfile(g.profile);
        setEmployee(g.employee);
        setRecordsError(SIN_CONEXION_MSG);
        marcarDatosGuardados(true);
      }
      return g;
    };
    const esperaRed = setTimeout(() => {
      if (conDatosGuardadosRef.current) return;
      void usarGuardados(true).then((g) => {
        if (g) setIsRecordsLoading(false);
      });
    }, ESPERA_RED_MS);

    let pErr: PostgrestError | null = null;
    let eErr: PostgrestError | null = null;
    let nextProfile: ProfileRecord | null = null;
    let nextEmployee: EmployeeRecord | null = null;

    try {
      // Sin sesión viva las consultas saldrían como anónimas y volverían vacías: parecería que no hay perfil.
      const viva = await supabase.auth.getSession();
      if (!viva.data.session) throw viva.error ?? new Error('Sin sesión activa');

      const bundleSelect = `${PROFILE_COLUMNS}, employees(${EMPLOYEE_COLUMNS})`;

      let profileRow: Record<string, unknown> | null = null;
      let embeddedEmps: Record<string, unknown>[] = [];

      try {
        const bundleRes = await withTimeout(
          supabase.from('profiles').select(bundleSelect).eq('id', uid).maybeSingle(),
          PROFILE_FETCH_TIMEOUT_MS,
          'profiles+employees'
        );
        if (bundleRes.error) {
          logProfileFetchFailure('profiles_embed_employees', uid, bundleRes.error);
          pErr = bundleRes.error;
        } else {
          const raw = (bundleRes.data ?? null) as Record<string, unknown> | null;
          if (raw) {
            profileRow = raw;
            embeddedEmps = normalizeEmbeddedEmployees(raw.employees);
          }
        }
      } catch (e) {
        logProfileFetchFailure('profiles_embed_employees_timeout', uid, e instanceof Error ? e : null, {
          cause: 'timeout_or_network',
        });
        pErr = null;
        profileRow = null;
      }

      if (pErr || !profileRow) {
        const soloRes = await withTimeout(
          supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', uid).maybeSingle(),
          PROFILE_FETCH_TIMEOUT_MS,
          'profiles_only'
        );
        if (soloRes.error) {
          logProfileFetchFailure('profiles_only', uid, soloRes.error);
          pErr = soloRes.error;
          profileRow = null;
        } else {
          pErr = null;
          profileRow = (soloRes.data ?? null) as Record<string, unknown> | null;
        }
      } else {
        pErr = null;
      }

      if (profileRow && !pErr) {
        nextProfile = mapProfileRow(profileRow, uid);
      }

      const profileCompanyId = profileRow
        ? ((profileRow.company_id as string | null | undefined) ?? undefined)
        : undefined;

      let employeePick: Record<string, unknown> | null = null;

      if (!pErr && embeddedEmps.length > 0) {
        employeePick = pickEmployeeRow(embeddedEmps, uid, profileCompanyId ?? null);
        if (embeddedEmps.length > 1 && !profileCompanyId) {
          console.warn(
            '[QuantixHR] Varios expedientes para el mismo usuario. Se usa el más reciente / activo. Asigna company_id en profiles o unifica expedientes.'
          );
        }
      }

      if (!pErr && !employeePick) {
        /**
         * Enlace auth ↔ expediente: este cliente asume `employees.user_id` = `profiles.id` (= auth.uid()).
         * Si en tu proyecto solo existe `profile_id` (sin `user_id`), la carga fallará hasta alinear esquema/RLS
         * (p. ej. política `profile_id = auth.uid()` en `scripts/sql/mobile_auth_self_read_rls.sql`).
         */
        const baseEmp = () =>
          supabase.from('employees').select(EMPLOYEE_COLUMNS).eq('user_id', uid);

        let empQuery = baseEmp();
        if (profileCompanyId && String(profileCompanyId).length > 0) {
          empQuery = empQuery.eq('company_id', profileCompanyId);
        }

        let empRes = await withTimeout(
          empQuery.order('created_at', { ascending: false }).limit(12),
          PROFILE_FETCH_TIMEOUT_MS,
          'employees_by_user'
        );

        if (empRes.error) {
          logProfileFetchFailure('employees', uid, empRes.error);
          eErr = empRes.error;
        } else {
          let rows = (empRes.data ?? []) as Record<string, unknown>[];
          if (
            rows.length === 0 &&
            profileCompanyId &&
            String(profileCompanyId).length > 0
          ) {
            empRes = await withTimeout(
              baseEmp().order('created_at', { ascending: false }).limit(12),
              PROFILE_FETCH_TIMEOUT_MS,
              'employees_fallback_sin_company_filter'
            );
            if (empRes.error) {
              logProfileFetchFailure('employees_fallback', uid, empRes.error);
              eErr = empRes.error;
            } else {
              eErr = null;
              rows = (empRes.data ?? []) as Record<string, unknown>[];
            }
          } else {
            eErr = null;
          }

          if (!eErr) {
            if (rows.length > 1 && !profileCompanyId) {
              console.warn(
                '[QuantixHR] Varios expedientes para el mismo usuario. Se usa el más reciente / activo. Asigna company_id en profiles o unifica expedientes.'
              );
            }
            const pick = pickEmployeeRow(rows, uid, profileCompanyId ?? null);
            employeePick = pick;
          }
        }
      } else if (!pErr && employeePick) {
        eErr = null;
      } else if (pErr) {
        eErr = null;
      }

      if (!pErr && employeePick) {
        nextEmployee = mapEmployeeRow(employeePick, uid);
      }

      /** Si `profiles.company_id` viene vacío pero el expediente sí tiene empresa, hidratar el perfil en memoria (noticias, RLS). */
      let profileForState = nextProfile;
      if (profileForState && nextEmployee?.company_id) {
        const pc = profileForState.company_id;
        const profileCompanyMissing = pc == null || String(pc).trim() === '';
        if (profileCompanyMissing) {
          profileForState = { ...profileForState, company_id: nextEmployee.company_id };
        }
      }

      if (seq !== cargaSeqRef.current) return null;
      contesto = true;
      // Un error sin código es que no hubo respuesta de la base (sin red o cortada), no un rechazo.
      if ((pErr && !pErr.code) || (eErr && !eErr.code)) {
        const guardados = await usarGuardados();
        if (guardados) return guardados;
        if (seq !== cargaSeqRef.current) return null;
      }
      marcarDatosGuardados(false);
      setProfile(profileForState);
      setEmployee(nextEmployee);

      const snapshot: AuthRecordsSnapshot = { profile: profileForState, employee: nextEmployee };
      if (!pErr && !eErr && profileForState) void guardarIdentidad(uid, snapshot);

      const ORPHAN_COMPANY_MSG =
        'Tu usuario no está asignado a ninguna empresa. Contacta a RRHH.';
      const ORPHAN_EMPLOYEE_MSG =
        'No encontramos un expediente de empleado vinculado a tu cuenta. Contacta a RRHH.';
      const ORPHAN_NO_PROFILE_MSG =
        'No hay un perfil de aplicación para tu cuenta. Contacta a RRHH.';

      if (pErr && eErr) {
        setRecordsError(
          'No pudimos cargar tu perfil ni tu expediente de empleado. Revisa tu conexión o permisos de acceso.'
        );
      } else if (pErr) {
        setRecordsError(
          'No pudimos cargar tu perfil. Algunas funciones pueden estar limitadas hasta que se restablezca la conexión.'
        );
      } else if (eErr) {
        setRecordsError(
          'No pudimos cargar tu expediente de empleado. El reloj y otros módulos pueden no estar disponibles.'
        );
      } else if (!profileForState) {
        setRecordsError(ORPHAN_NO_PROFILE_MSG);
      } else if (!profileForState.company_id && !nextEmployee) {
        setRecordsError(ORPHAN_COMPANY_MSG);
      } else if (profileForState.company_id && !nextEmployee) {
        // Perfil con empresa pero sin expediente: cuentas administrativas / externas (acceso válido).
        setRecordsError(null);
      } else {
        setRecordsError(null);
      }

      return snapshot;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      logProfileFetchFailure('refresh_unexpected', uid, e instanceof Error ? e : null);
      if (seq !== cargaSeqRef.current) return null;
      contesto = true;
      const guardados = await usarGuardados();
      if (guardados || seq !== cargaSeqRef.current) return guardados;
      const isTimeout = msg.includes('Timeout');
      if (isTimeout) {
        console.error('[AuthContext] Carga de perfil cancelada por tiempo de espera.', { uid, msg });
        setRecordsError(
          'La conexión tardó demasiado. Revisa tu red y pulsa Reintentar.'
        );
      } else {
        setRecordsError(
          'No pudimos sincronizar tu cuenta con el servidor. Revisa la conexión y pulsa Reintentar.'
        );
      }
      return null;
    } finally {
      clearTimeout(esperaRed);
      if (seq === cargaSeqRef.current) {
        cargandoRef.current = false;
        setIsRecordsLoading(false);
      }
    }
  }, [session?.user?.id, recargarAcceso, marcarDatosGuardados]);

  useEffect(() => {
    // En cada cambio de sesión, refrescamos el perfil + employee.
    void refresh();
  }, [refresh]);

  // Con datos guardados en pantalla: volver a cargar al regresar a la app y cada 30 s, hasta que haya red.
  useEffect(() => {
    if (!conDatosGuardados) return;
    const reintentar = () => {
      if (!cargandoRef.current) void refresh();
    };
    const reintento = setInterval(reintentar, REINTENTO_DATOS_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') reintentar();
    });
    return () => {
      clearInterval(reintento);
      sub.remove();
    };
  }, [conDatosGuardados, refresh]);

  /** Sin empresa explícita: la del expediente (o la del perfil para cuentas sin expediente). */
  const empresaPropia = employee?.company_id ?? profile?.company_id ?? null;

  const puede = useCallback(
    (modulo: ModuloAcceso, nivel: NivelAcceso, empresaId?: string | null) =>
      puedeEn(niveles, modulo, nivel, empresaId ?? empresaPropia),
    [niveles, empresaPropia]
  );

  const puedeAlguna = useCallback(
    (puertas: PuertaAcceso[], empresaId?: string | null) =>
      puedeAlgunaEn(niveles, puertas, empresaId ?? empresaPropia),
    [niveles, empresaPropia]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isLoading: isSessionLoading || isRecordsLoading,
      profile,
      employee,
      authProfile: profile,
      employeeRecord: employee,
      isOperativeEmployee: hasOperativeEmployeeRecord(employee),
      recordsError,
      niveles,
      puede,
      puedeAlguna,
      accesoListo,
      accesoError,
      refresh,
      refreshProfile: refresh,
    }),
    [
      session,
      isSessionLoading,
      isRecordsLoading,
      profile,
      employee,
      recordsError,
      niveles,
      puede,
      puedeAlguna,
      accesoListo,
      accesoError,
      refresh,
    ]
  );

  const authDebugSig = JSON.stringify({
    uid: session?.user?.id ?? null,
    profileId: profile?.id ?? null,
    profileCompanyId: profile?.company_id ?? null,
    employeeId: employee?.id ?? null,
    employeeCompanyId: employee?.company_id ?? null,
    recordsError: recordsError ?? null,
    isLoading: isSessionLoading || isRecordsLoading,
  });
  if (authDebugSig !== authDebugSigRef.current) {
    authDebugSigRef.current = authDebugSig;
    console.log('ESTADO AUTH:', { authProfile: profile, employeeRecord: employee });
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

