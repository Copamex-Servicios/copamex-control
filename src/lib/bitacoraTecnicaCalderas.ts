import { exigirCuentaReporte } from './reporteOperativo'
import { leerReportesIndividuales, prepararReportesIndividuales } from './reportesIndividuales'
import { supabase } from './supabase'
import { mayusculasNota, normalizarNota } from './notasOperativas'
import { consultarResumenesTecnicosPlanta } from './reportesTecnicosPlanta'
import { borradorBitacoraCalderas, equiposCalderas, pilasCalderas, equiposAguaCalderas } from './tiposBitacoraCalderas'
import { esCalderaConHoras, estadosCalderaConHoras, estadosEquipoCalderas } from './tiposBitacoraCalderas'
import { prepararHorasCaldera } from './horasCalderas'
import type { BorradorBitacoraCalderas } from './tiposBitacoraCalderas'
import { esFechaOperativa, esTipoTurno } from './turnos'
import type { TipoTurno } from './tiposTurno'
import { etiquetaOperadoresTurno, relacionOperadorAcompanante, relacionOperadorPrincipal } from './tiposTurno'

export interface ReporteTecnicoCalderas {
  id: string
  turnoId: string
  cuentaId: string
  creadoEn: string
  revision: number
  versionFormato: 1 | 2
  unidadCondensado: 'PSI' | 'kg/cm²'
  borrador: BorradorBitacoraCalderas
}
export class ErrorReporteCalderas extends Error {
  readonly incierto: boolean
  readonly conflicto: boolean
  readonly sinCambios: boolean
  constructor(mensaje: string, incierto = false, conflicto = false, sinCambios = false) {
    super(mensaje); this.incierto = incierto; this.conflicto = conflicto; this.sinCambios = sinCambios
  }
}
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(v)
function objeto(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ErrorReporteCalderas('No se pudo comprobar el reporte técnico. Actualiza la consulta.')
  return v as Record<string, unknown>
}
function numero(v: unknown): string {
  if (v === null) return ''
  if ((typeof v !== 'number' && typeof v !== 'string') || String(v).trim() === '' || !Number.isFinite(Number(v))) {
    throw new ErrorReporteCalderas('El reporte contiene una medición no reconocida.')
  }
  return String(v)
}
function opcion<T extends string>(v: unknown, opciones: readonly T[]): T | '' {
  if (v === null) return ''
  if (typeof v !== 'string' || !opciones.includes(v as T)) throw new ErrorReporteCalderas('El reporte contiene un estado no reconocido.')
  return v as T
}
function texto(v: unknown): string {
  if (v === null) return ''
  if (typeof v !== 'string') throw new ErrorReporteCalderas('El reporte contiene un comentario no reconocido.')
  return v
}
export function leerReporteCalderas(snapshot: unknown, turnoId: string): ReporteTecnicoCalderas {
  const s = objeto(snapshot), r = objeto(s.registro)
  if (!uuid(r.id) || r.turno_id !== turnoId || !uuid(r.creado_por) || (r.version_formato !== 1 && r.version_formato !== 2)
    || !Number.isSafeInteger(r.revision) || Number(r.revision) < 0 || typeof r.creado_en !== 'string'
    || !Number.isFinite(Date.parse(r.creado_en))) throw new ErrorReporteCalderas('No se pudo comprobar el turno del reporte técnico.')
  const borrador = borradorBitacoraCalderas()
  borrador.reporteRelevante = texto(r.reporte_relevante ?? null)
  const reportes = leerReportesIndividuales(r.reportes_operadores)
  if (reportes) borrador.reportesOperadores = reportes
  const unidadCondensado = r.version_formato === 1 ? 'PSI' : 'kg/cm²'
  if (r.version_formato === 2 && r.presion_condensado_unidad !== 'kg/cm²') throw new ErrorReporteCalderas('No se pudo comprobar la unidad de condensado del reporte.')
  const camposServicio = { norte: 'bomba_norte_servicio', sur: 'bomba_sur_servicio', pozo1: 'pozo_1_servicio', pozo2: 'pozo_2_servicio' } as const
  for (const e of equiposAguaCalderas) {
    const valor = r[camposServicio[e.id]]
    if (r.version_formato === 2 && valor !== null && valor !== true) throw new ErrorReporteCalderas('No se pudo comprobar la selección en servicio.')
    borrador.servicioAgua[e.id] = r.version_formato === 2 && valor === true
  }
  for (const campo of Object.keys(borrador.mediciones) as (keyof typeof borrador.mediciones)[]) {
    const valor = campo === 'dureza_total_ppm' ? r[campo] ?? null : r[campo]
    borrador.mediciones[campo] = numero(valor)
  }
  borrador.estadoUF = opcion(r.estado_uf, ['Servicio', 'Alarmada (F/S)', 'Lavado'])
  borrador.comentariosUF = texto(r.comentarios_uf)
  borrador.comentariosPilas = texto(r.comentarios_pilas ?? null)
  borrador.comentariosCompresores = texto(r.comentarios_compresores ?? null)
  if (!Array.isArray(s.equipos) || s.equipos.length !== 12 || !Array.isArray(s.pilas) || s.pilas.length !== 4) {
    throw new ErrorReporteCalderas('El detalle técnico está incompleto. Actualiza la consulta.')
  }
  const equipos = s.equipos.map(objeto), pilas = s.pilas.map(objeto)
  if (new Set(equipos.map(e => e.equipo)).size !== 12 || new Set(pilas.map(p => p.pila)).size !== 4
    || [...equipos, ...pilas].some(e => e.reporte_id !== r.id)) throw new ErrorReporteCalderas('El detalle técnico no corresponde al reporte.')
  for (const equipo of equiposCalderas) {
    const e = equipos.find(e => e.equipo === equipo.id)
    if (!e || (equipo.id.startsWith('caldera_') && (e.presion !== null || e.presion_unidad !== null))
      || (equipo.id.startsWith('sulzer_') && e.presion_unidad !== unidadCondensado)) throw new ErrorReporteCalderas('Revisa las unidades del reporte técnico.')
    const caldera = esCalderaConHoras(equipo.id)
    borrador.equipos[equipo.id] = { estado: opcion(e.estado, caldera ? estadosCalderaConHoras : estadosEquipoCalderas), presion: numero(e.presion) }
    if (caldera) {
      const servicio = numero(e.horas_servicio ?? null), precalentamiento = numero(e.horas_precalentamiento ?? null)
      borrador.horasCalderas[equipo.id] = { servicio, precalentamiento, registrar: Number(servicio) > 0 || Number(precalentamiento) > 0 }
    }
  }
  for (const n of ['1', '2', '3', '4'] as const) {
    const e = equipos.find(e => e.equipo === `compresor_${n}`)
    if (!e) throw new ErrorReporteCalderas('Falta un compresor en el reporte técnico.')
    borrador.compresores[n] = opcion(e.estado, ['Servicio', 'Preparado', 'Mantenimiento'])
  }
  for (const pila of pilasCalderas) {
    const p = pilas.find(p => p.pila === pila.id)
    if (!p) throw new ErrorReporteCalderas('Falta una pila en el reporte técnico.')
    borrador.pilas[pila.id] = { nivel: numero(p.nivel), bomba: texto(p.bomba), presion: numero(p.presion) }
  }
  return { id: r.id, turnoId, cuentaId: r.creado_por, creadoEn: r.creado_en, revision: Number(r.revision),
    versionFormato: r.version_formato, unidadCondensado, borrador }
}

// Enviar decimales como texto evita redondearlos en JavaScript. PostgreSQL normaliza NULL y cero.
export function prepararDatosCalderas(b: BorradorBitacoraCalderas, original?: BorradorBitacoraCalderas, turno?: TipoTurno) {
  const reportesOperadores = prepararReportesIndividuales(b.reportesOperadores)
  if (!b.reporteRelevante.trim() || mayusculasNota(b.reporteRelevante).trim().length > 4000) throw new ErrorReporteCalderas('Escribe el reporte relevante del turno (hasta 4,000 caracteres).')
  if (normalizarNota(b.comentariosPilas).length > 4000) throw new ErrorReporteCalderas('Los comentarios de Pilas de suministro admiten hasta 4,000 caracteres.')
  if (normalizarNota(b.comentariosCompresores).length > 4000) throw new ErrorReporteCalderas('Los comentarios de Compresores admiten hasta 4,000 caracteres.')
  const medir = (v: string, campo: string) => {
    if (!v.trim()) throw new ErrorReporteCalderas(`Completa el campo: ${campo}.`)
    if (!Number.isFinite(Number(v))) throw new ErrorReporteCalderas('Revisa las mediciones numéricas antes de guardar.')
    return v.trim()
  }
  const estado = (v: string, opciones: readonly string[], campo: string) => {
    if (!opciones.includes(v)) throw new ErrorReporteCalderas(`Selecciona una opción para: ${campo}.`)
    return v
  }
  const equipos = Object.fromEntries(equiposCalderas.map(e => {
    if (e.id.startsWith('caldera_') && b.equipos[e.id].presion.trim()) throw new ErrorReporteCalderas('Las Calderas no registran presión.')
    const estadoEquipo = estado(b.equipos[e.id].estado, esCalderaConHoras(e.id) ? estadosCalderaConHoras : estadosEquipoCalderas, `Estado de ${e.nombre}`)
    return [e.id, { estado: estadoEquipo,
      presion: e.id.startsWith('sulzer_') ? estadoEquipo === 'Servicio' ? medir(b.equipos[e.id].presion, `Presión de ${e.nombre}`) : '0' : null,
      ...prepararHorasCaldera(e.id, e.nombre, b, original, turno) }]
  }))
  const mediciones = Object.fromEntries(Object.entries(b.mediciones).map(([k, v]) => {
    // Los reportes anteriores no tenían dureza: si sigue vacía al corregirlos, conservar NULL.
    if (k === 'dureza_total_ppm' && original && !v.trim() && !original.mediciones.dureza_total_ppm.trim()) return [k, null]
    return [k, medir(v, k)]
  }))
  return {
    reporteRelevante: mayusculasNota(b.reporteRelevante).trim(),
    ...(reportesOperadores ? { reportesOperadores } : {}),
    comentariosPilas: normalizarNota(b.comentariosPilas),
    comentariosCompresores: normalizarNota(b.comentariosCompresores),
    versionFormato: 2 as const,
    servicioAgua: Object.fromEntries(equiposAguaCalderas.map(e => [e.id, b.servicioAgua[e.id] ? true : null])),
    mediciones, equipos,
    pilas: Object.fromEntries(pilasCalderas.map(p => {
      const pila = b.pilas[p.id]
      const nivel = medir(pila.nivel, `${p.nombre}: nivel`)
      if (!p.capturaBombaYPresion) {
        const anterior = (original ?? b).pilas[p.id]
        return [p.id, { nivel, bomba: anterior.bomba.trim() || null, presion: anterior.presion.trim() || null }]
      }
      if (!pila.bomba.trim()) throw new ErrorReporteCalderas(`Completa el campo: ${p.nombre}: bomba.`)
      return [p.id, { nivel, bomba: pila.bomba.trim(), presion: medir(pila.presion, `${p.nombre}: presión`) }]
    })),
    compresores: Object.fromEntries(Object.entries(b.compresores).map(([k, v]) => [k, estado(v, ['Servicio', 'Preparado', 'Mantenimiento'], `Estado del Compresor ${k}`)])),
    estadoUF: estado(b.estadoUF, ['Servicio', 'Alarmada (F/S)', 'Lavado'], 'Estado de la UF'), comentariosUF: normalizarNota(b.comentariosUF),
  }
}
export interface EnvioReporteCalderas {
  operativo?: boolean
  supervisor?: boolean
  reporteId?: string
  revisionEsperada?: number
  creadoEn?: string
  id: string
  turnoId: string
  cuentaId: string
  datos: ReturnType<typeof prepararDatosCalderas>
}
function fallo(error: unknown, mutacion = false): never {
  const e = objeto(error), codigo = typeof e.code === 'string' ? e.code : ''
  if (mutacion && codigo === '22023' && e.message === 'No hay cambios para registrar.') {
    throw new ErrorReporteCalderas('No hay cambios para guardar.', false, false, true)
  }
  const definitivo = /^[\dA-Z]{5}$/.test(codigo) || ['PGRST202', 'PGRST203', 'PGRST301', 'PGRST302'].includes(codigo)
  const mensaje = mutacion && codigo === 'PGRST202' ? 'Falta instalar la actualización del reporte relevante del turno. La captura sigue disponible.'
    : codigo === '40001' ? 'El reporte cambió. Actualiza antes de corregir.'
    : codigo === '23505' ? 'El turno ya tiene un reporte o la solicitud ya fue utilizada. Actualiza la consulta.'
    : codigo === '42501' ? 'No está autorizado el guardado para esta cuenta y turno. Actualiza la consulta.'
    : codigo === '22023' ? 'Revisa los campos y las unidades del reporte técnico.'
    : mutacion ? 'No llegó la confirmación del reporte. Reintenta el envío original.' : 'No se pudo consultar el reporte técnico. Reintenta.'
  throw new ErrorReporteCalderas(mensaje, mutacion && !definitivo, codigo === '40001' || codigo === '23505' || codigo === '42501')
}
export async function consultarReporteCalderas(turnoId: string, signal: AbortSignal): Promise<ReporteTecnicoCalderas | null> {
  const { data: cabecera, error } = await supabase.from('bitacora_calderas').select('id').eq('turno_id', turnoId).abortSignal(signal).maybeSingle()
  if (error) fallo(error)
  if (cabecera === null) return null
  const id = objeto(cabecera).id
  if (!uuid(id)) throw new ErrorReporteCalderas('No se pudo comprobar el identificador del reporte.')
  return consultarDetalleReporteCalderas(id, turnoId, signal)
}
export async function consultarDetalleReporteCalderas(id: string, turnoId: string, signal: AbortSignal, compartido = false): Promise<ReporteTecnicoCalderas> {
  if (!uuid(id) || !uuid(turnoId)) throw new ErrorReporteCalderas('El identificador del reporte no es válido.')
  const respuesta = await supabase.rpc(compartido ? 'consultar_bitacora_tecnica_planta' : 'consultar_bitacora_tecnica', { p_modulo: 'bitacora_calderas', p_id: id }).abortSignal(signal)
  if (respuesta.error) fallo(respuesta.error)
  const detalle = objeto(respuesta.data), turno = objeto(detalle.turno)
  const reporte = leerReporteCalderas(detalle.snapshot, turnoId)
  if (detalle.modulo !== 'bitacora_calderas' || turno.id !== turnoId || turno.area !== 'calderas' || reporte.id !== id) {
    throw new ErrorReporteCalderas('La consulta corresponde a otro turno o área.')
  }
  return reporte
}
export interface ResumenReporteCalderas {
  id: string
  turnoId: string
  fechaOperativa: string
  turno: TipoTurno
  operador: string
  creadoEn: string
  revision: number
}
export interface FiltrosReportesCalderas { desde: string; hasta: string; turno: TipoTurno | 'todos' }
export async function consultarHistorialReportesCalderas(filtros: FiltrosReportesCalderas, pagina: number, signal: AbortSignal, compartido = false, limite = 20) {
  if (!Number.isSafeInteger(pagina) || pagina < 0 || (filtros.desde && !esFechaOperativa(filtros.desde))
    || (filtros.hasta && !esFechaOperativa(filtros.hasta)) || (filtros.turno !== 'todos' && !esTipoTurno(filtros.turno))
    || (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta)) throw new ErrorReporteCalderas('Revisa las fechas y el turno de la consulta.')
  if (compartido) return consultarResumenesTecnicosPlanta('calderas', filtros, pagina, signal, limite)
  // La misma consulta sirve a la cuenta del área y a Administración; RLS decide la lectura.
  let consulta = supabase.from('bitacora_calderas').select(
    `id,turno_id,creado_en,revision,turno:turnos_operativos!inner(id,fecha_operativa,area,turno,operador_id,operador_acompanante_id,${relacionOperadorPrincipal},${relacionOperadorAcompanante})`,
  ).eq('turno.area', 'calderas')
  if (filtros.desde) consulta = consulta.gte('turno.fecha_operativa', filtros.desde)
  if (filtros.hasta) consulta = consulta.lte('turno.fecha_operativa', filtros.hasta)
  if (filtros.turno !== 'todos') consulta = consulta.eq('turno.turno', filtros.turno)
  const { data, error } = await consulta.order('creado_en', { ascending: false }).order('id', { ascending: false })
    .range(pagina * limite, pagina * limite + limite).abortSignal(signal)
  if (error) fallo(error)
  if (!Array.isArray(data)) throw new ErrorReporteCalderas('No se pudo comprobar el historial técnico.')
  const filas = data.slice(0, limite).map(v => {
    const r = objeto(v), t = objeto(r.turno), o = objeto(t.operador)
    const oa = t.operador_acompanante === null ? null : objeto(t.operador_acompanante)
    if (!uuid(r.id) || !uuid(r.turno_id) || t.id !== r.turno_id || t.area !== 'calderas' || !esFechaOperativa(t.fecha_operativa)
      || !esTipoTurno(t.turno) || typeof o.nombre !== 'string' || !o.nombre.trim()
      || (t.operador_acompanante_id === null ? oa !== null : typeof oa?.nombre !== 'string' || !String(oa.nombre).trim())
      || typeof r.creado_en !== 'string'
      || !Number.isFinite(Date.parse(r.creado_en)) || !Number.isSafeInteger(r.revision) || Number(r.revision) < 0) {
      throw new ErrorReporteCalderas('Se recibió un reporte con datos de turno incompletos.')
    }
    return { id: r.id, turnoId: r.turno_id, fechaOperativa: t.fecha_operativa, turno: t.turno,
      operador: etiquetaOperadoresTurno(o.nombre, typeof oa?.nombre === 'string' ? oa.nombre : null), creadoEn: r.creado_en, revision: Number(r.revision) } satisfies ResumenReporteCalderas
  })
  if (new Set(filas.map(r => r.id)).size !== filas.length) throw new ErrorReporteCalderas('Se recibieron reportes técnicos repetidos.')
  return { filas, hayMas: data.length > limite }
}
export async function enviarReporteCalderas(envio: EnvioReporteCalderas, signal: AbortSignal): Promise<ReporteTecnicoCalderas> {
  if (envio.operativo) exigirCuentaReporte(envio.cuentaId, "calderas", envio.supervisor)
  let respuestaRPC
  try {
    respuestaRPC = await supabase.rpc(envio.operativo ? 'guardar_reporte_operativo' : 'guardar_bitacora_tecnica_calderas_v3', {
      p_id: envio.id, p_turno_id: envio.turnoId, p_datos: envio.datos,
      ...(envio.operativo ? { p_area: "calderas", p_reporte_id: envio.reporteId ?? null, p_revision_esperada: envio.revisionEsperada ?? null } : {}),
    }).abortSignal(signal)
  } catch {
    throw new ErrorReporteCalderas('No llegó la confirmación del reporte. Reintenta el envío original.', true)
  }
  if (envio.operativo) exigirCuentaReporte(envio.cuentaId, "calderas", envio.supervisor)
  if (respuestaRPC.error) fallo(respuestaRPC.error, true)
  try {
    const respuesta = objeto(respuestaRPC.data)
    const reporte = leerReporteCalderas(respuesta.snapshot, envio.turnoId)
    if (respuesta.confirmado !== true || typeof respuesta.reintento !== 'boolean' || respuesta.id !== envio.id
      || reporte.id !== (envio.reporteId ?? envio.id) || reporte.cuentaId !== envio.cuentaId || reporte.versionFormato !== 2) throw new Error('Confirmación inconsistente')
    if (envio.reporteId && (envio.revisionEsperada === undefined || reporte.revision < envio.revisionEsperada + 1 || reporte.creadoEn !== envio.creadoEn)) throw new Error('La respuesta no confirma esta corrección.')
    return reporte
  } catch (e) {
    throw new ErrorReporteCalderas(e instanceof ErrorReporteCalderas ? e.message : 'No llegó una confirmación válida. Reintenta el envío original.', true)
  }
}
