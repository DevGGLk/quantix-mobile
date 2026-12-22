/**
 * Asistencia → Quién marcó (web, 21/12/2026) anota con qué teléfono se marcó cada entrada y salida, para
 * avisar cuando dos personas marcan desde el mismo. La entrada de la app ya pasa por la web
 * (/api/time-entries/clock-in), pero la salida se cierra directo en la base (clock_out_employee) y quedaba
 * sin teléfono. Esto le avisa a la web en cuanto la salida quedó registrada.
 *
 * Nunca falla hacia afuera ni demora la salida: si no hay conexión o la web no responde, la salida ya está
 * guardada y solo falta el teléfono. Va bajo /api/time-entries para llevar la misma cookie de teléfono
 * que la entrada.
 */
const TIMEOUT_MS = 10_000;

/** `apiBase`: la dirección de la web (EXPO_PUBLIC_QUANTIX_API_URL), la misma que usa la entrada. */
export async function avisarSalidaALaWeb(
  apiBase: string,
  timeEntryId: string | null | undefined,
  accessToken: string | null | undefined,
  enviar: typeof fetch = fetch
): Promise<boolean> {
  const base = apiBase.replace(/\/$/, '');
  if (!timeEntryId || !accessToken || !base) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await enviar(`${base}/api/time-entries/salida-equipo`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ time_entry_id: timeEntryId }),
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
