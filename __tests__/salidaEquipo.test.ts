import { avisarSalidaALaWeb } from '../lib/salidaEquipo';

const JORNADA = '11111111-1111-4111-8111-111111111111';
const BASE = 'https://app.quantixhr.com';

describe('avisar la salida a la web (Quién marcó)', () => {
  it('manda la jornada con la sesión a la ruta que guarda el teléfono', async () => {
    const fetchFalso = jest.fn(async () => ({ ok: true }) as Response);
    await expect(
      avisarSalidaALaWeb(`${BASE}/`, JORNADA, 'token-1', fetchFalso as unknown as typeof fetch)
    ).resolves.toBe(true);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/time-entries/salida-equipo`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-1');
    expect(JSON.parse(String(init.body))).toEqual({ time_entry_id: JORNADA });
  });

  it('sin jornada, sin sesión o sin dirección de la web no manda nada', async () => {
    const fetchFalso = jest.fn();
    const f = fetchFalso as unknown as typeof fetch;
    await expect(avisarSalidaALaWeb(BASE, null, 'token-1', f)).resolves.toBe(false);
    await expect(avisarSalidaALaWeb(BASE, JORNADA, undefined, f)).resolves.toBe(false);
    await expect(avisarSalidaALaWeb('', JORNADA, 'token-1', f)).resolves.toBe(false);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('sin conexión o con la web caída no lanza: la salida ya quedó guardada', async () => {
    const sinRed = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(
      avisarSalidaALaWeb(BASE, JORNADA, 'token-1', sinRed as unknown as typeof fetch)
    ).resolves.toBe(false);
    const caida = jest.fn(async () => ({ ok: false, status: 500 }) as Response);
    await expect(
      avisarSalidaALaWeb(BASE, JORNADA, 'token-1', caida as unknown as typeof fetch)
    ).resolves.toBe(false);
  });
});
