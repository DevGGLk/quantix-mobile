import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import type { RootStackNavigation } from '../types/navigation';
import { supabase } from '../lib/supabase';
import { theme } from '../lib/theme';
import { useAuth } from '../lib/AuthContext';
import { esRechazoPorPermiso, mensajeSinAcceso } from '../lib/acceso';
import { hayAlguienMas } from '../lib/equipoVisible';
import { AvisoEquipoNoVisible } from '../components/AvisoEquipoNoVisible';
import { errorMessage } from '../lib/errorMessage';
import {
  DISCIPLINARY_ADMIN_INCIDENT_TYPES,
  type DisciplinaryAdminIncidentTypeId,
} from '../lib/disciplinaryAdminTypes';

type ProfileOption = {
  id: string;
  first_name: string | null;
  last_name: string | null;
};

export default function ReportarIncidenciaScreen() {
  const navigation = useNavigation<RootStackNavigation>();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { session, employee, puede, accesoListo } = useAuth();

  // Por permiso (acceso_mio): Cumplimiento y Disciplina con edición en la empresa del expediente.
  const companyId = employee?.company_id ?? null;
  const allowed: boolean | null = !session?.user?.id
    ? false
    : accesoListo
      ? puede('discipline', 'write', companyId)
      : null;
  const [employees, setEmployees] = useState<ProfileOption[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  /** Tiene el permiso, pero la base aún no le deja leer al personal (lectura por rol hasta F5/F6). */
  const [equipoNoVisible, setEquipoNoVisible] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<ProfileOption | null>(null);
  const [tipo, setTipo] = useState<DisciplinaryAdminIncidentTypeId>(
    DISCIPLINARY_ADMIN_INCIDENT_TYPES[0].id
  );
  const [descripcion, setDescripcion] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadEmployees() {
      try {
        setLoadingEmployees(true);
        setEquipoNoVisible(false);

        const { data: empData, error: empError } = await supabase
          .from('employees')
          .select('id, user_id, first_name, last_name')
          .eq('company_id', employee?.company_id ?? '')
          .order('last_name', { ascending: true });

        if (empError) {
          console.error('ReportarIncidencia employees:', empError.message);
          if (isMounted) {
            setEmployees([]);
            Alert.alert(
              'Error de Conexión',
              'No pudimos cargar el listado de empleados. Revisa tu conexión o permisos de acceso.'
            );
          }
          return;
        }

        if (isMounted) {
          const rows = (empData ?? []) as Record<string, unknown>[];
          const opts: ProfileOption[] = rows.map((row) => ({
            id: String(row.id ?? ''),
            first_name: typeof row.first_name === 'string' ? row.first_name : null,
            last_name: typeof row.last_name === 'string' ? row.last_name : null,
          }));
          setEmployees(opts);
          // Regla 1: si la base solo le deja verse a sí mismo, no hay a quién elegir.
          setEquipoNoVisible(!hayAlguienMas(rows, session?.user?.id ?? ''));
        }
      } catch (e) {
        console.error('ReportarIncidencia loadEmployees:', e);
        if (isMounted) {
          setEmployees([]);
          Alert.alert(
            'Error de Conexión',
            errorMessage(e) || 'No pudimos cargar esta pantalla. Intenta de nuevo más tarde.'
          );
        }
      } finally {
        if (isMounted) setLoadingEmployees(false);
      }
    }

    if (allowed) void loadEmployees();
    else setEmployees([]);
    return () => {
      isMounted = false;
    };
  }, [allowed, session?.user?.id, employee?.company_id]);

  const handleGuardar = async () => {
    if (!selectedEmployee) {
      Alert.alert('Campo requerido', 'Selecciona un empleado.');
      return;
    }
    if (!descripcion.trim()) {
      Alert.alert('Campo requerido', 'Escribe una descripción.');
      return;
    }
    if (!companyId) {
      Alert.alert('Error', 'No se pudo identificar la empresa.');
      return;
    }

    try {
      setIsSubmitting(true);

      if (!session?.user?.id) {
        Alert.alert('Error', 'No se pudo obtener tu sesión.');
        return;
      }

      const payload = {
        employee_id: selectedEmployee.id,
        company_id: companyId,
        type: tipo,
        reason: descripcion.trim(),
        severity:
          tipo === 'merito' ? 'leve' : tipo === 'amonestacion' ? 'grave' : 'moderada',
      };

      const { error } = await supabase.from('disciplinary_records').insert(payload);
      if (error) throw error;

      Alert.alert('Registrado', 'La incidencia/mérito ha sido registrado.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (e: unknown) {
      console.error('Error al guardar incidencia:', e);
      if (esRechazoPorPermiso(e)) {
        // F2c: la pantalla se abre por permiso, pero la base todavía guarda incidencias solo con
        // Nómina con edición o liderazgo corporativo (disciplinary_records_admin_all) hasta F5/F6.
        Alert.alert(
          'No se guardó',
          'Tienes el permiso «Cumplimiento y Disciplina», pero por ahora registrar incidencias y méritos lo hace RRHH. Pídele a RRHH que la registre; tu descripción sigue aquí para que la copies.'
        );
        return;
      }
      Alert.alert('Error', errorMessage(e) || 'No se pudo guardar.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (allowed === null || (allowed && loadingEmployees)) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={styles.loadingText}>Cargando...</Text>
      </View>
    );
  }

  if (!allowed) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <Text style={styles.unauthorizedText}>{mensajeSinAcceso('discipline', 'write')}</Text>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.backBtnText}>Volver</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (equipoNoVisible) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <AvisoEquipoNoVisible
          titulo="Todavía no puedes elegir a tu personal aquí"
          texto="Tienes el permiso «Cumplimiento y Disciplina», pero la lista del personal sale del directorio de RRHH, que por ahora en la app solo leen administración y RRHH. Pídele a RRHH que registre la incidencia o el mérito por ti."
          acciones={[{ etiqueta: 'Volver', onPress: () => navigation.goBack() }]}
        />
      </View>
    );
  }

  const employeeName = (p: ProfileOption) =>
    [p.first_name, p.last_name].filter(Boolean).join(' ') || p.id;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingTop: insets.top }]}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : headerHeight}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Reportar Incidencia / Mérito</Text>

        <Text style={styles.label}>Empleado</Text>
        <View style={styles.employeeList}>
          {employees.map((emp) => (
            <TouchableOpacity
              key={emp.id}
              style={[
                styles.employeeChip,
                selectedEmployee?.id === emp.id && styles.employeeChipSelected,
              ]}
              onPress={() => setSelectedEmployee(emp)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.employeeChipText,
                  selectedEmployee?.id === emp.id && styles.employeeChipTextSelected,
                ]}
              >
                {employeeName(emp)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        {employees.length === 0 && (
          <Text style={styles.hint}>No hay empleados en esta empresa.</Text>
        )}

        <Text style={styles.label}>Tipo</Text>
        <View style={styles.tipoRow}>
          {DISCIPLINARY_ADMIN_INCIDENT_TYPES.map((t) => (
            <TouchableOpacity
              key={t.id}
              style={[styles.tipoBtn, tipo === t.id && styles.tipoBtnSelected]}
              onPress={() => setTipo(t.id)}
              activeOpacity={0.8}
            >
              <Text style={[styles.tipoBtnText, tipo === t.id && styles.tipoBtnTextSelected]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Descripción</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={descripcion}
          onChangeText={setDescripcion}
          placeholder="Detalle del hecho..."
          placeholderTextColor={theme.textMuted}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
        />

        <TouchableOpacity
          style={[styles.button, isSubmitting && styles.buttonDisabled]}
          onPress={handleGuardar}
          disabled={isSubmitting}
          activeOpacity={0.9}
        >
          {isSubmitting ? (
            <ActivityIndicator color={theme.backgroundAlt} />
          ) : (
            <Text style={styles.buttonText}>Guardar</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.background,
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 24,
    paddingBottom: 48,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: theme.textSecondary,
  },
  unauthorizedText: {
    fontSize: 16,
    color: theme.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
  },
  backBtn: {
    backgroundColor: theme.primary,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  backBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.backgroundAlt,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.textPrimary,
    marginBottom: 24,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.textSecondary,
    marginBottom: 10,
  },
  employeeList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  employeeChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: theme.backgroundAlt,
    borderWidth: 1,
    borderColor: theme.border,
  },
  employeeChipSelected: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  employeeChipText: {
    fontSize: 14,
    color: theme.textSecondary,
    fontWeight: '500',
  },
  employeeChipTextSelected: {
    color: theme.backgroundAlt,
  },
  hint: {
    fontSize: 13,
    color: theme.textMuted,
    marginBottom: 16,
  },
  tipoRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  tipoBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: theme.backgroundAlt,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
  },
  tipoBtnSelected: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  tipoBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.textSecondary,
  },
  tipoBtnTextSelected: {
    color: theme.backgroundAlt,
  },
  input: {
    backgroundColor: theme.backgroundAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: theme.textPrimary,
    marginBottom: 20,
  },
  textArea: {
    minHeight: 100,
    paddingTop: 12,
  },
  button: {
    backgroundColor: theme.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.8,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.backgroundAlt,
  },
});
