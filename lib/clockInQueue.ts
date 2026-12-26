import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Cola de entradas marcadas sin conexión.
 *
 * Sin red, la marca se guarda con un offline_hash idempotente y se envía por el MISMO endpoint
 * (/api/time-entries/clock-in) al volver la conexión, junto con la hora en que se tocó el botón
 * (`queuedAtIso`). Desde el 25/12/2026 vale ESA hora: si llega en 5 minutos o menos se registra sola; si
 * tarda más, RRHH la confirma. Por eso ya no vence a las 4 horas: antes se registraba con la hora del envío
 * y una marca vieja creaba una jornada falsa; al descartarla se perdía sin que nadie se enterara (caso
 * Fidel, 24/12/2026). Una marca solo sale de la cola cuando el servidor contesta.
 */
const QUEUE_KEY = 'quantix.clockInQueue.v1';

export type QueuedClockIn = {
  offlineHash: string;
  /** Cuenta que marcó: en un teléfono compartido no se envía con la sesión de otra persona. */
  userId?: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  isMocked: boolean;
  /** Hora en que se tocó «Marcar Entrada». */
  queuedAtIso: string;
};

/** El servidor saca la hora de aquí cuando la versión de la app no la manda aparte: tiene que ser la del toque. */
export function newOfflineHash(marcadaMs: number = Date.now()): string {
  return `off-${marcadaMs}-${Math.random().toString(36).slice(2, 10)}`;
}

async function readQueue(): Promise<QueuedClockIn[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedClockIn[]) : [];
  } catch {
    return [];
  }
}

/** Falla si el teléfono no deja guardar: quien marca tiene que saber que su marca NO quedó guardada. */
export async function enqueueClockIn(item: QueuedClockIn): Promise<void> {
  const q = await readQueue();
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify([...q, item]));
}

/** Las marcas de otra cuenta esperan a que esa persona vuelva a entrar en este teléfono. */
const esDe = (item: QueuedClockIn, userId: string | null): boolean => !item.userId || item.userId === userId;

export async function pendingClockIns(userId: string | null): Promise<QueuedClockIn[]> {
  return (await readQueue()).filter((i) => esDe(i, userId));
}

/** En qué quedó la marca según el servidor; `rechazada` = la revisó y no la aceptó. */
export type EstadoMarca = 'registrada' | 'por_confirmar' | 'en_revision' | 'repetida' | 'rechazada';

export type FlushSendResult = { status: 'respondida'; estado: EstadoMarca; message: string | null } | { status: 'network' };

/**
 * ¿El servidor revisó la marca y dijo que no? Solo entonces sale de la cola. Un error pasajero, o la página de
 * una red que no deja pasar, no son una respuesta de QuantixHR: la marca se conserva.
 */
export const esRechazoFirme = (status: number, explicado: boolean): boolean =>
  explicado && status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status);

export type MarcaEnviada = { item: QueuedClockIn; estado: EstadoMarca; message: string | null };

let enCurso: Promise<MarcaEnviada[]> | null = null;

/**
 * Envía las marcas guardadas de esta cuenta, de la más vieja a la más nueva, y devuelve en qué quedó cada
 * una. Al primer fallo de red se detiene: las demás tampoco van a salir. Un solo envío a la vez.
 */
export function flushClockInQueue(
  userId: string | null,
  send: (item: QueuedClockIn) => Promise<FlushSendResult>
): Promise<MarcaEnviada[]> {
  enCurso ??= (async () => {
    const enviadas: MarcaEnviada[] = [];
    try {
      for (const item of await pendingClockIns(userId)) {
        const r = await send(item);
        if (r.status === 'network') break;
        enviadas.push({ item, estado: r.estado, message: r.message });
        // Se relee: mientras se enviaba pudo entrar otra marca a la cola.
        const resto = (await readQueue()).filter((i) => i.offlineHash !== item.offlineHash);
        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(resto)).catch(() => undefined);
      }
    } finally {
      enCurso = null;
    }
    return enviadas;
  })();
  return enCurso;
}

/** ¿Con esta marca la persona quedó adentro? Entonces no hay que marcar otra vez. */
export const abrioJornada = (m: MarcaEnviada): boolean => m.estado === 'registrada' || m.estado === 'por_confirmar';

/** Cuándo se hizo una marca guardada: «a las 8:02 a. m.», o «el 24/12 a las 8:02 a. m.» si no es de hoy. */
export function cuandoMarco(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'sin hora';
  const dia = (x: Date) => x.toLocaleDateString('es-NI', { timeZone: 'America/Managua', day: '2-digit', month: '2-digit' });
  const hora = d.toLocaleTimeString('es-NI', { timeZone: 'America/Managua', hour: 'numeric', minute: '2-digit', hour12: true });
  return dia(d) === dia(ahora) ? `a las ${hora}` : `el ${dia(d)} a las ${hora}`;
}

/** Lo que se le dice a la persona cuando su marca guardada llega. El mensaje del servidor ya dice qué hacer. */
export function textoMarcaEnviada(m: MarcaEnviada): string {
  const cuando = cuandoMarco(m.item.queuedAtIso);
  if (m.estado === 'rechazada') {
    return `La entrada que marcaste ${cuando} no se registró. ${m.message ?? ''} Si estás en tu trabajo, marca de nuevo; si no, avisa a RRHH a qué hora entraste.`.replace(/\s+/g, ' ');
  }
  if (m.message) return m.message;
  if (m.estado === 'en_revision') return `RRHH ya tiene la entrada que marcaste ${cuando} y la va a confirmar.`;
  if (m.estado === 'repetida') return `La entrada que marcaste ${cuando} estaba repetida: ya tenías una.`;
  return `La entrada que marcaste ${cuando} ya se envió y quedó registrada.`;
}
