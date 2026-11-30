import React from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../lib/theme';

export type AccionAviso = {
  etiqueta: string;
  /** Pantalla de la web a abrir (dirección completa) o una acción dentro de la app. */
  url?: string;
  onPress?: () => void;
};

/**
 * Aviso para quien tiene el permiso pero la base todavía no le deja ver al personal (lectura de
 * `employees` por rol hasta F5/F6): dice por qué la pantalla sale vacía y qué hacer (regla 1).
 */
export function AvisoEquipoNoVisible({
  titulo,
  texto,
  acciones = [],
}: {
  titulo: string;
  texto: string;
  acciones?: AccionAviso[];
}) {
  return (
    <View style={s.card} accessibilityRole="alert">
      <View style={s.fila}>
        <Ionicons name="information-circle" size={22} color="#1D4ED8" />
        <Text style={s.titulo}>{titulo}</Text>
      </View>
      <Text style={s.texto}>{texto}</Text>
      {acciones.length > 0 && (
        <View style={s.acciones}>
          {acciones.map((a) => (
            <TouchableOpacity
              key={a.etiqueta}
              style={s.boton}
              activeOpacity={0.85}
              accessibilityRole="button"
              onPress={() => {
                if (a.onPress) a.onPress();
                else if (a.url) void Linking.openURL(a.url);
              }}
            >
              <Text style={s.botonTexto}>{a.etiqueta}</Text>
              <Ionicons name={a.url ? 'open-outline' : 'chevron-forward'} size={14} color={theme.primary} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: theme.cardBorderRadius,
    padding: 14,
    gap: 8,
  },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titulo: { flex: 1, fontSize: 15, fontWeight: '800', color: '#1E3A8A' },
  texto: { fontSize: 13, lineHeight: 19, color: '#1E40AF' },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  boton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.backgroundAlt,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  botonTexto: { fontSize: 13, fontWeight: '700', color: theme.primary },
});
