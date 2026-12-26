jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
// Babel de Expo cambia process.env.EXPO_PUBLIC_* por este módulo, que viene como ESM y Jest no lo lee.
jest.mock('expo/virtual/env', () => ({ env: process.env }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthApiError, AuthRetryableFetchError, createClient } from '@supabase/supabase-js';
import { borrarIdentidad, conTope, esFallaDeRed, guardarIdentidad, leerIdentidad, leerSesionGuardada } from '../lib/sinConexion';

const URL_PRUEBA = 'https://proyecto.supabase.co';
const SESION = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'ana' } };

describe('abrir la app sin internet', () => {
  const urlAntes = process.env.EXPO_PUBLIC_SUPABASE_URL;
  beforeEach(async () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = URL_PRUEBA;
    await AsyncStorage.clear();
  });
  afterAll(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = urlAntes;
  });

  it('lee la sesión vencida de la misma clave donde la guarda supabase-js', async () => {
    const cliente = createClient(URL_PRUEBA, 'k', { auth: { persistSession: false, autoRefreshToken: false } });
    const clave = (cliente.auth as unknown as { storageKey: string }).storageKey;
    await AsyncStorage.setItem(clave, JSON.stringify(SESION));
    expect((await leerSesionGuardada())?.user.id).toBe('ana');
  });

  it('sin sesión guardada, o si está dañada, pide iniciar sesión', async () => {
    expect(await leerSesionGuardada()).toBeNull();
    await AsyncStorage.setItem('sb-proyecto-auth-token', '{roto');
    expect(await leerSesionGuardada()).toBeNull();
    await AsyncStorage.setItem('sb-proyecto-auth-token', JSON.stringify({ ...SESION, refresh_token: '' }));
    expect(await leerSesionGuardada()).toBeNull();
  });

  it('distingue la falta de red de una sesión que ya no sirve', () => {
    expect(esFallaDeRed(new AuthRetryableFetchError('Network request failed', 0))).toBe(true);
    expect(esFallaDeRed(new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'))).toBe(false);
    expect(esFallaDeRed(null)).toBe(false);
  });

  it('los datos guardados son solo de esa persona y se borran al cerrar sesión', async () => {
    await guardarIdentidad('ana', { nombre: 'Ana' });
    expect(await leerIdentidad('ana')).toEqual({ nombre: 'Ana' });
    expect(await leerIdentidad('luis')).toBeNull();
    await borrarIdentidad();
    expect(await leerIdentidad('ana')).toBeNull();
  });

  it('no espera más de la cuenta', async () => {
    expect(await conTope(new Promise(() => undefined), 5, 'tarde')).toBe('tarde');
    expect(await conTope(Promise.resolve('listo'), 1000, 'tarde')).toBe('listo');
  });
});
