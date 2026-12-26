jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  abrioJornada,
  cuandoMarco,
  enqueueClockIn,
  esRechazoFirme,
  flushClockInQueue,
  newOfflineHash,
  pendingClockIns,
  textoMarcaEnviada,
  type EstadoMarca,
  type FlushSendResult,
  type QueuedClockIn,
} from '../lib/clockInQueue';

function item(overrides: Partial<QueuedClockIn> = {}): QueuedClockIn {
  return {
    offlineHash: newOfflineHash(),
    userId: 'ana',
    latitude: 12.92,
    longitude: -85.91,
    accuracy: 10,
    isMocked: false,
    queuedAtIso: new Date().toISOString(),
    ...overrides,
  };
}

const respondida = (estado: EstadoMarca, message: string | null = null): FlushSendResult => ({
  status: 'respondida',
  estado,
  message,
});
const hashes = async (userId: string | null) => (await pendingClockIns(userId)).map((i) => i.offlineHash);

describe('cola de entradas marcadas sin conexión', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('la marca sale de la cola solo cuando el servidor contesta', async () => {
    await enqueueClockIn(item({ offlineHash: 'a' }));
    await enqueueClockIn(item({ offlineHash: 'b' }));
    await enqueueClockIn(item({ offlineHash: 'c' }));
    await enqueueClockIn(item({ offlineHash: 'd' }));

    const intentadas: string[] = [];
    const enviadas = await flushClockInQueue('ana', async (i) => {
      intentadas.push(i.offlineHash);
      if (i.offlineHash === 'a') return respondida('registrada');
      if (i.offlineHash === 'b') return respondida('rechazada', 'Ubicación simulada');
      return { status: 'network' };
    });

    expect(enviadas.map((e) => [e.item.offlineHash, e.estado, e.message])).toEqual([
      ['a', 'registrada', null],
      ['b', 'rechazada', 'Ubicación simulada'],
    ]);
    // Sin red en la tercera: la cuarta ni se intenta, y las dos se conservan.
    expect(intentadas).toEqual(['a', 'b', 'c']);
    expect(await hashes('ana')).toEqual(['c', 'd']);
  });

  it('una marca de hace días no vence: se envía con la hora en que se marcó (caso Fidel)', async () => {
    const hace3dias = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    await enqueueClockIn(item({ offlineHash: 'vieja', queuedAtIso: hace3dias }));

    const horas: string[] = [];
    const enviadas = await flushClockInQueue('ana', async (i) => {
      horas.push(i.queuedAtIso);
      return respondida('en_revision');
    });

    expect(horas).toEqual([hace3dias]);
    expect(enviadas).toHaveLength(1);
    expect(await pendingClockIns('ana')).toHaveLength(0);
  });

  it('en un teléfono compartido no envía la marca de otra persona con esta sesión', async () => {
    await enqueueClockIn(item({ offlineHash: 'de-ana' }));
    await enqueueClockIn(item({ offlineHash: 'de-luis', userId: 'luis' }));
    await enqueueClockIn(item({ offlineHash: 'version-vieja', userId: undefined }));

    const enviadas = await flushClockInQueue('luis', async () => respondida('registrada'));

    expect(enviadas.map((e) => e.item.offlineHash)).toEqual(['de-luis', 'version-vieja']);
    expect(await hashes('ana')).toEqual(['de-ana']);
  });

  it('dos envíos a la vez son uno solo: la marca no se manda dos veces', async () => {
    await enqueueClockIn(item({ offlineHash: 'a' }));
    let envios = 0;
    const send = async () => {
      envios += 1;
      return respondida('registrada');
    };
    const [x, y] = await Promise.all([flushClockInQueue('ana', send), flushClockInQueue('ana', send)]);
    expect(envios).toBe(1);
    expect(x).toEqual(y);
  });

  it('una marca guardada mientras se envía otra no se pierde', async () => {
    await enqueueClockIn(item({ offlineHash: 'a' }));
    await flushClockInQueue('ana', async () => {
      await enqueueClockIn(item({ offlineHash: 'nueva' }));
      return respondida('registrada');
    });
    expect(await hashes('ana')).toEqual(['nueva']);
  });

  it('si el teléfono no deja guardar, quien marca se entera', async () => {
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disco lleno'));
    await expect(enqueueClockIn(item())).rejects.toThrow('disco lleno');
  });

  it('el identificador lleva la hora del toque y no se repite', () => {
    expect(newOfflineHash(1766671320000)).toMatch(/^off-1766671320000-[a-z0-9]+$/);
    expect(new Set(Array.from({ length: 50 }, () => newOfflineHash())).size).toBe(50);
  });
});

describe('qué cuenta como respuesta de QuantixHR', () => {
  it('solo un 4xx explicado saca la marca de la cola', () => {
    expect(esRechazoFirme(400, true)).toBe(true);
    expect(esRechazoFirme(403, true)).toBe(true);
    // Página de la red del local, sesión vencida, demasiados intentos, servidor caído: se conserva.
    expect(esRechazoFirme(403, false)).toBe(false);
    for (const s of [401, 408, 425, 429, 500, 503]) expect(esRechazoFirme(s, true)).toBe(false);
  });
});

describe('lo que se le dice a la persona', () => {
  const ahora = new Date('2026-12-25T20:00:00Z');
  const enviada = (estado: EstadoMarca, message: string | null = null) => ({ item: item(), estado, message });

  it('la hora lleva el día solo si no es de hoy', () => {
    expect(cuandoMarco('2026-12-25T14:02:00Z', ahora)).toMatch(/^a las 8:02/);
    expect(cuandoMarco('2026-12-24T14:02:00Z', ahora)).toMatch(/^el 24\/12 a las 8:02/);
  });

  it('usa el mensaje del servidor; un rechazo dice además qué hacer', () => {
    expect(textoMarcaEnviada(enviada('por_confirmar', 'Quedó con tu hora.'))).toBe('Quedó con tu hora.');
    expect(textoMarcaEnviada(enviada('rechazada', 'Ubicación simulada.'))).toMatch(/Ubicación simulada\. Si estás en tu trabajo, marca de nuevo/);
    for (const e of ['registrada', 'por_confirmar', 'en_revision', 'repetida'] as const) {
      expect(textoMarcaEnviada(enviada(e))).toMatch(/que marcaste a las/);
    }
  });

  it('solo una marca que abrió la jornada evita marcar otra vez', () => {
    expect((['registrada', 'por_confirmar', 'en_revision', 'repetida', 'rechazada'] as const).filter((e) => abrioJornada(enviada(e)))).toEqual([
      'registrada',
      'por_confirmar',
    ]);
  });
});
