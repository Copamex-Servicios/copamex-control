import { exigirAdminRevision } from './revisionCapturas'
import { supabase } from './supabase'
import { esFechaOperativa } from './turnos'

export type ModuloMedicion = 'pozos' | 'uf'
export type AgrupacionMedicion = 'dia' | 'mes'
export type ConsumoMedicion = {
  periodo: string
  consumo1: number
  consumo2: number
  rechazo: number
}

const filasPorPagina = 50

export async function consultarHistorialMedicionesAdmin(
  cuenta: string, modulo: ModuloMedicion, mes: string, agrupacion: AgrupacionMedicion, signal: AbortSignal,
): Promise<ConsumoMedicion[]> {
  if (!esFechaOperativa(`${mes}-01`)) throw new Error('Selecciona un mes válido.')
  const anual = agrupacion === 'mes'
  const prefijo = anual ? mes.slice(0, 4) : mes
  const inicio = anual ? `${prefijo}-01-01` : `${mes}-01`

  const consumos = new Map<string, ConsumoMedicion>()
  let ultima: { id: string; fecha_operativa: string } | undefined
  for (let offset = 0; ; offset += filasPorPagina - 1) {
    signal.throwIfAborted()
    exigirAdminRevision(cuenta)
    const { data, error } = await supabase.rpc('consultar_historial_mediciones_admin', {
      p_modulo: modulo, p_limite: filasPorPagina, p_offset: offset,
    }).abortSignal(signal)
    signal.throwIfAborted()
    exigirAdminRevision(cuenta)
    if (error) throw new Error(error.message || 'No se pudo consultar el historial de capturas.')
    const { filas, mas } = data ?? {}
    if (!Array.isArray(filas) || typeof mas !== 'boolean' || (mas && filas.length !== filasPorPagina)) {
      throw new Error('El historial de capturas llegó incompleto. Intenta de nuevo.')
    }
    // La primera fila de cada página nueva coincide con la última de la anterior.
    if (ultima && (filas[0]?.id !== ultima.id || filas[0]?.fecha_operativa !== ultima.fecha_operativa)) {
      throw new Error('El historial cambió durante la consulta. Vuelve a descargar el PDF.')
    }
    for (const fila of ultima ? filas.slice(1) : filas) {
      if (!esFechaOperativa(fila?.fecha_operativa) || typeof fila.id !== 'string'
        || (ultima && fila.fecha_operativa > ultima.fecha_operativa)) {
        throw new Error('El historial de capturas llegó incompleto. Intenta de nuevo.')
      }
      ultima = fila
      if (fila.fecha_operativa < inicio) return [...consumos.values()].reverse()
      if (!fila.fecha_operativa.startsWith(`${prefijo}-`)) continue
      const { consumo1, consumo2 } = fila
      const rechazo = modulo === 'uf' ? fila.rechazo : 0
      if (![consumo1, consumo2, rechazo].every(valor => typeof valor === 'number' && Number.isFinite(valor))) {
        throw new Error('Hay volúmenes inválidos en el historial de capturas.')
      }
      const periodo = anual ? fila.fecha_operativa.slice(0, 7) : fila.fecha_operativa
      const consumo = consumos.get(periodo) ?? { periodo, consumo1: 0, consumo2: 0, rechazo: 0 }
      consumo.consumo1 += consumo1
      consumo.consumo2 += consumo2
      consumo.rechazo += rechazo
      consumos.set(periodo, consumo)
    }
    if (!mas) return [...consumos.values()].reverse()
  }
}
