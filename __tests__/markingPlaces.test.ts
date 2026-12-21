jest.mock('../lib/supabase', () => ({ supabase: {} }));

import { nearestMarkingPoint, toleranciaGps, type MarkingPoint } from '../lib/markingPlaces';

// Caso real (auditoría 2026-07-14): Kevin Pozo — cargo INVENTARIO en Chefellas
// con segundo punto "Oficina GGL" (en Woods). La app vieja solo miraba
// employees.branch_id y lo rebotaba desde GGL; el modelo multi-punto lo acepta.
const CHEFELLAS: MarkingPoint = {
  name: 'Chefellas Pizza y Mas',
  lat: 12.9222793,
  lon: -85.9201898,
  radiusMeters: 50,
};
const OFICINA_GGL: MarkingPoint = {
  name: 'Oficina GGL',
  lat: 12.9265883,
  lon: -85.9169853,
  radiusMeters: 25,
};

describe('nearestMarkingPoint (advisory multi-punto)', () => {
  const points = [CHEFELLAS, OFICINA_GGL];

  it('caso Kevin: parado en Oficina GGL está DENTRO (aunque su sucursal quede a ~590 m)', () => {
    const r = nearestMarkingPoint(points, 12.92659, -85.91698, null);
    expect(r).not.toBeNull();
    expect(r!.point.name).toBe('Oficina GGL');
    expect(r!.inside).toBe(true);
    expect(r!.distanceMeters).toBeLessThan(25);
  });

  it('en Chefellas está DENTRO del punto primario', () => {
    const r = nearestMarkingPoint(points, 12.9222793, -85.9201898, null);
    expect(r!.point.name).toBe('Chefellas Pizza y Mas');
    expect(r!.inside).toBe(true);
  });

  it('lejos de todo: FUERA, reporta el más cercano con su distancia', () => {
    const r = nearestMarkingPoint(points, 12.9, -85.95, null);
    expect(r!.inside).toBe(false);
    expect(r!.distanceMeters).toBeGreaterThan(1000);
  });

  it('sin puntos: null', () => {
    expect(nearestMarkingPoint([], 12.9, -85.9, null)).toBeNull();
  });

  it('prefiere un punto DENTRO aunque el centro de otro esté más cerca', () => {
    const chico: MarkingPoint = { name: 'chico', lat: 12.93, lon: -85.92, radiusMeters: 5 };
    const grande: MarkingPoint = { name: 'grande', lat: 12.9302, lon: -85.92, radiusMeters: 100 };
    // A ~11 m del centro de "chico" (fuera de su radio 5 m) pero dentro de "grande".
    const r = nearestMarkingPoint([chico, grande], 12.9301, -85.92, null);
    expect(r!.point.name).toBe('grande');
    expect(r!.inside).toBe(true);
  });
});

// Caso real (21/12/2026): Glammy Eventos tenía radio 12 m y el pin a ~22 m de donde marca el
// personal. El servidor aceptaba (descuenta la imprecisión del GPS) y la app avisaba «estás fuera».
describe('nearestMarkingPoint descuenta la imprecisión del GPS igual que el servidor', () => {
  const GLAMMY: MarkingPoint = {
    name: 'Glammy Eventos',
    lat: 12.926775541188395,
    lon: -85.91679272147111,
    radiusMeters: 12,
  };
  const lectura = { lat: 12.926705, lon: -85.916969 }; // a ~21 m, ±15 m: el servidor la aceptó

  it('a 21 m con ±15 m está DENTRO y conserva la distancia real', () => {
    const r = nearestMarkingPoint([GLAMMY], lectura.lat, lectura.lon, 15);
    expect(r!.inside).toBe(true);
    expect(Math.round(r!.distanceMeters)).toBe(21);
  });

  it('la misma lectura muy precisa (±5 m), o sin dato de precisión, está FUERA', () => {
    expect(nearestMarkingPoint([GLAMMY], lectura.lat, lectura.lon, 5)!.inside).toBe(false);
    expect(nearestMarkingPoint([GLAMMY], lectura.lat, lectura.lon, null)!.inside).toBe(false);
  });

  it('una lectura muy imprecisa no perdona más de 50 m', () => {
    // A ~81 m del pin: con 12 + 50 de margen sigue fuera, aunque el teléfono diga ±140 m.
    const r = nearestMarkingPoint([GLAMMY], 12.9275, -85.9168, 140);
    expect(r!.distanceMeters).toBeGreaterThan(62);
    expect(r!.inside).toBe(false);
  });

  it('con dos puntos posibles elige el más cercano, como el servidor', () => {
    const vecino: MarkingPoint = { name: 'OFICINAS GGL', lat: 12.926711, lon: -85.917322, radiusMeters: 30 };
    expect(nearestMarkingPoint([vecino, GLAMMY], lectura.lat, lectura.lon, 15)!.point.name).toBe('Glammy Eventos');
  });

  it('toleranciaGps: tope 50 m y cero si no hay un dato válido', () => {
    expect([15, 50, 140, 0, -1, NaN, null, undefined].map(toleranciaGps)).toEqual([15, 50, 50, 0, 0, 0, 0, 0]);
  });
});
