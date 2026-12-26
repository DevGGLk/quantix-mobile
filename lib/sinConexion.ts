import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';

/**
 * Abrir la app sin internet.
 *
 * La sesión se renueva cada hora. Sin red no se puede renovar, y la app lo tomaba como «sin sesión»: mandaba
 * a iniciar sesión (imposible sin internet) y no dejaba guardar la marca. Aquí está lo último que se supo de
 * la persona, solo para mostrar la app y guardar su entrada en el teléfono: el servidor no acepta nada hasta
 * que la sesión se renueve de verdad.
 */

/** Lo que se espera a la red antes de usar lo guardado. */
export const ESPERA_RED_MS = 4_000;

/** La clave donde supabase-js guarda la sesión (la que usa por defecto). */
function claveSesion(): string | null {
  const m = /^https?:\/\/([^./]+)\./.exec(process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '');
  return m ? `sb-${m[1]}-auth-token` : null;
}

/** No se pudo hablar con el servidor de sesiones (sin red, o caído). Distinto de «la sesión ya no sirve». */
export const esFallaDeRed = (error: unknown): boolean => isAuthRetryableFetchError(error);

/** La sesión que quedó en el teléfono, aunque esté vencida. Null si cerró sesión. */
export async function leerSesionGuardada(): Promise<Session | null> {
  const clave = claveSesion();
  if (!clave) return null;
  try {
    const s = JSON.parse((await AsyncStorage.getItem(clave)) ?? 'null') as Session | null;
    return s?.user?.id && s.refresh_token ? s : null;
  } catch {
    return null;
  }
}

const CLAVE_IDENTIDAD = 'quantix.identidad.v1';

/** Perfil y expediente de la última carga correcta (sin salario ni cédula: la app no los pide). */
export async function guardarIdentidad<T>(uid: string, datos: T): Promise<void> {
  await AsyncStorage.setItem(CLAVE_IDENTIDAD, JSON.stringify({ uid, datos })).catch(() => undefined);
}

export async function leerIdentidad<T>(uid: string): Promise<T | null> {
  try {
    const g = JSON.parse((await AsyncStorage.getItem(CLAVE_IDENTIDAD)) ?? 'null') as { uid?: string; datos?: T } | null;
    return g?.uid === uid ? (g.datos ?? null) : null;
  } catch {
    return null;
  }
}

export async function borrarIdentidad(): Promise<void> {
  await AsyncStorage.removeItem(CLAVE_IDENTIDAD).catch(() => undefined);
}

/** `promesa`, o `siTarda` si no contestó a tiempo. No la cancela. */
export function conTope<T, F>(promesa: PromiseLike<T>, ms: number, siTarda: F): Promise<T | F> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(promesa),
    new Promise<F>((resolve) => {
      reloj = setTimeout(() => resolve(siTarda), ms);
    }),
  ]).finally(() => {
    if (reloj) clearTimeout(reloj);
  });
}
