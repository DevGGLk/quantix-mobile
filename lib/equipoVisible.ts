import { supabase } from './supabase';

/**
 * F2c: las pantallas de gestión se abren por permiso, pero varias listas del equipo todavía salen
 * de `employees`, cuya lectura en la base sigue siendo por rol (administración y RRHH) hasta F5/F6.
 * Un supervisor con el permiso entra y la RLS le deja la lista vacía. Esto lo detecta, sin mirar el
 * rol, para que la pantalla diga por qué y qué hacer (regla 1) en vez de quedar en blanco.
 */

const WEB_BASE = (process.env.EXPO_PUBLIC_QUANTIX_API_URL ?? 'https://app.quantixhr.com').replace(/\/$/, '');

/** Dirección de una pantalla de la web (la web móvil es la herramienta de todos). */
export function urlWeb(ruta: string): string {
  return `${WEB_BASE}${ruta.startsWith('/') ? ruta : `/${ruta}`}`;
}

/**
 * ¿La base te deja leer a alguien más del personal de la empresa? `false`: solo te ves a ti (las
 * listas del equipo van a salir vacías); `null`: no se pudo saber (no avisa).
 */
export async function veoAlPersonal(companyId: string, viewerUserId: string): Promise<boolean | null> {
  const { count, error } = await supabase
    .from('employees')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .or(`user_id.is.null,user_id.neq.${viewerUserId}`);
  if (error) {
    console.warn('[equipoVisible] no se pudo contar el personal visible:', error.message);
    return null;
  }
  return (count ?? 0) > 0;
}

/** Con las filas que ya trajo la pantalla: ¿hay alguien que no sea yo? */
export function hayAlguienMas(filas: { user_id?: unknown }[], viewerUserId: string): boolean {
  return filas.some((f) => f.user_id !== viewerUserId);
}
