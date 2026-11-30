import { exigirBitacora } from './bitacoraAdministrativa'
import { clavesIndicadores, leerValorIndicador, periodoAnterior } from './indicadoresMensualesRelevantes'
import type { IndicadoresMensuales } from './indicadoresMensualesRelevantes'
import { supabase } from './supabase'

export interface IndicadoresGuardados {
  revision: number
  valores: IndicadoresMensuales
}

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function leerRegistro(datos: unknown): IndicadoresGuardados {
  if (!objeto(datos) || typeof datos.revision !== 'number' || !Number.isSafeInteger(datos.revision)
      || datos.revision < 1 || !objeto(datos.valores)) throw new Error('La respuesta de indicadores está incompleta.')
  const valores: IndicadoresMensuales = {}
  for (const clave of clavesIndicadores) {
    const valor = datos.valores[clave]
    if (valor === undefined) continue
    if (typeof valor !== 'string') throw new Error('La respuesta de indicadores no es válida.')
    valores[clave] = leerValorIndicador(clave, valor)
  }
  return { valores, revision: datos.revision }
}

function mensajeError(error: { code?: string }) {
  if (error.code === '40001') return 'Los indicadores cambiaron. Vuelve a importar el Word antes de guardar.'
  if (error.code === 'PGRST202') return 'Falta aplicar la migración de indicadores mensuales en Supabase.'
  if (error.code === '42501') return 'Solo Administración puede consultar o guardar los indicadores.'
  if (error.code === '22023') return 'Revisa el mes y los valores del documento.'
  return 'No se pudo confirmar la operación de indicadores. Reintenta.'
}

export async function consultarIndicadoresRelevantes(mes: string, incluirAnterior = false, signal?: AbortSignal) {
  const cuenta = exigirBitacora(true).clave
  periodoAnterior(mes)
  signal?.throwIfAborted()
  const solicitud = supabase.rpc('consultar_indicadores_relevantes', { p_mes: mes + '-01', p_incluir_anterior: incluirAnterior })
  const { data, error } = await (signal ? solicitud.abortSignal(signal) : solicitud)
  signal?.throwIfAborted()
  if (exigirBitacora(true).clave !== cuenta) throw new Error('La cuenta cambió durante la consulta.')
  if (error) throw new Error(mensajeError(error))
  if (!objeto(data)) throw new Error('La respuesta de indicadores no es válida.')
  const actual = data.actual === null ? null : leerRegistro(data.actual)
  const anterior = data.anterior === null ? null : leerRegistro(data.anterior)
  return {
    actual: actual && Object.keys(actual.valores).length ? actual : null,
    anterior: anterior && Object.keys(anterior.valores).length ? anterior : null,
    revisionActual: actual?.revision ?? null,
  }
}

export async function guardarIndicadoresRelevantes(mes: string, valores: IndicadoresMensuales, revision: number | null) {
  const cuenta = exigirBitacora(true).clave
  periodoAnterior(mes)
  const cambios = Object.fromEntries(clavesIndicadores.flatMap(clave => {
    const valor = leerValorIndicador(clave, valores[clave] ?? '')
    return valor === null ? [] : [[clave, valor]]
  }))
  if (!Object.keys(cambios).length) throw new Error('Captura al menos un indicador para guardar.')
  const { data, error } = await supabase.rpc('guardar_indicadores_relevantes', {
    p_mes: mes + '-01', p_valores: cambios, p_revision: revision,
  })
  if (exigirBitacora(true).clave !== cuenta) throw new Error('La cuenta cambió durante el guardado.')
  if (error) throw new Error(mensajeError(error))
  return leerRegistro(data)
}

export async function eliminarIndicadoresRelevantes(mes: string, revision: number) {
  const cuenta = exigirBitacora(true).clave
  periodoAnterior(mes)
  const { data, error } = await supabase.rpc('eliminar_indicadores_relevantes', {
    p_mes: mes + '-01', p_revision: revision,
  })
  if (exigirBitacora(true).clave !== cuenta) throw new Error('La cuenta cambió durante la eliminación.')
  if (error?.code === '40001') throw new Error('Los indicadores cambiaron. Consulta de nuevo los indicadores guardados.')
  if (error) throw new Error(mensajeError(error))
  if (data !== true) throw new Error('No se pudo confirmar la eliminación. Consulta de nuevo el mes.')
}
