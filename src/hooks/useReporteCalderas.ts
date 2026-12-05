import { useVentanaReporte } from './useVentanaReporte'
import { useEffect } from 'react'
import { create } from 'zustand'
import { useAuthStore } from '../stores/authStore'
import { useTurnoStore } from '../stores/turnoStore'
import { borradorBitacoraCalderas } from '../lib/tiposBitacoraCalderas'
import type { BorradorBitacoraCalderas } from '../lib/tiposBitacoraCalderas'
import { eliminarBorradorBitacoraLocal, guardarBorradorBitacoraLocal, leerBorradorBitacoraLocal, leerEstadoBorradorBitacoraLocal, normalizarBorradorBitacora } from '../lib/borradoresBitacoraLocal'
import { cargarBorradorReporte, descartarBorradorReporte, programarBorradorReporte, retirarBorradorReporte, versionBorradorReporte } from '../lib/borradoresReporteServidor'
import type { EstadoBorradorServidor } from '../lib/borradoresReporteServidor'
import type { TipoTurno } from '../lib/tiposTurno'
import { consultarReporteCalderas, enviarReporteCalderas, ErrorReporteCalderas, prepararDatosCalderas } from '../lib/bitacoraTecnicaCalderas'
import type { EnvioReporteCalderas, ReporteTecnicoCalderas } from '../lib/bitacoraTecnicaCalderas'

interface Captura {
  editando: boolean
  borrador: BorradorBitacoraCalderas
  reporte: ReporteTecnicoCalderas | null
  estado: 'sin-consultar' | 'cargando' | 'listo' | 'error'
  guardando: boolean
  pendiente: EnvioReporteCalderas | null
  mensaje: string | null
  borradorLocal: 'guardado' | 'recuperado' | 'error' | null
  borradorServidor?: EstadoBorradorServidor
  porSincronizar?: boolean
}
const nueva = (): Captura => ({ editando: false, borrador: borradorBitacoraCalderas(), reporte: null, estado: 'sin-consultar', guardando: false, pendiente: null, mensaje: null, borradorLocal: null })
const vacia = nueva()
// Mantiene solo el estado activo en memoria; el borrador editable también se respalda localmente.
const useCapturas = create<{ entradas: Record<string, Captura> }>()(() => ({ entradas: {} }))
const controles = new Set<AbortController>()
let generacion = 0
function cuentaActiva() {
  const a = useAuthStore.getState()
  return a.estado === 'autenticado' && a.perfil?.activo && a.perfil.rol === 'calderas'
    && a.sesion?.user.id === a.perfil.id ? a.perfil.id : null
}
useAuthStore.subscribe(() => {
  const cuenta = cuentaActiva()
  if (Object.keys(useCapturas.getState().entradas).some(k => !cuenta || !k.startsWith(`${cuenta}:`))) {
    generacion++
    for (const control of controles) control.abort()
    controles.clear()
    useCapturas.setState({ entradas: {} })
  }
})
function poner(clave: string, cambio: Partial<Captura>) {
  useCapturas.setState(s => ({ entradas: { ...s.entradas, [clave]: { ...(s.entradas[clave] ?? nueva()), ...cambio } } }))
}
async function limitado<T>(accion: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const control = new AbortController()
  controles.add(control)
  let temporizador: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([accion(control.signal), new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(() => { control.abort(); rechazar(new ErrorReporteCalderas('No llegó la respuesta a tiempo. Reintenta.', true)) }, 25000)
    })])
  } finally {
    clearTimeout(temporizador)
    controles.delete(control)
    control.abort()
  }
}
function sigue(cuentaId: string, g: number) { return cuentaActiva() === cuentaId && generacion === g }
function sincronizar(clave: string, cuentaId: string, turnoId: string, borrador: BorradorBitacoraCalderas, turno?: TipoTurno) {
  const g = generacion
  programarBorradorReporte({ cuenta: cuentaId, area: 'calderas', turnoId }, borrador,
    () => prepararDatosCalderas(borrador, undefined, turno),
    borradorServidor => { if (sigue(cuentaId, g)) poner(clave, { borradorServidor, porSincronizar: false }) })
}
async function consultar(clave: string, cuentaId: string, turnoId: string) {
  if (cuentaActiva() !== cuentaId || useCapturas.getState().entradas[clave]?.guardando) return
  if (useCapturas.getState().entradas[clave]?.pendiente?.reporteId) return
  const g = generacion
  poner(clave, { estado: 'cargando' })
  try {
    const reporte = await limitado(signal => consultarReporteCalderas(turnoId, signal))
    const contexto = { cuenta: cuentaId, area: 'calderas' as const, turnoId }
    const remoto = reporte ? undefined : await limitado(signal => cargarBorradorReporte(contexto,
      AbortSignal.any([signal, AbortSignal.timeout(5000)]))).catch(() => undefined)
    if (!sigue(cuentaId, g)) return
    if (reporte) {
      eliminarBorradorBitacoraLocal('calderas', cuentaId, turnoId)
      retirarBorradorReporte(contexto)
    }
    const local = reporte ? null : leerEstadoBorradorBitacoraLocal('calderas', cuentaId, turnoId, borradorBitacoraCalderas())
    const borradorServidor = remoto?.borrador ? normalizarBorradorBitacora(borradorBitacoraCalderas(), remoto.borrador) : null
    const coinciden = !!borradorServidor && (!local || JSON.stringify(local.borrador) === JSON.stringify(borradorServidor))
    const porSincronizar = !!local && remoto !== undefined && !coinciden
      && (remoto === null || remoto.version === local.versionServidor)
    const estadoServidor = coinciden ? 'guardado' : local && remoto && !porSincronizar ? 'conflicto' : undefined
    const borradorLocal = local?.borrador ?? borradorServidor
    const estadoLocal = useCapturas.getState().entradas[clave]?.borradorLocal
    poner(clave, { estado: 'listo', reporte, editando: false,
      ...(reporte ? { borrador: reporte.borrador, pendiente: null, mensaje: 'Reporte técnico registrado. Solo Administración puede corregirlo.', borradorLocal: null }
        : { borrador: borradorLocal ?? borradorBitacoraCalderas(), borradorLocal: borradorLocal ? estadoLocal === 'guardado' ? 'guardado' : 'recuperado' : null,
          borradorServidor: estadoServidor, porSincronizar, mensaje: null }) })
  } catch (error) {
    if (sigue(cuentaId, g)) {
      const borradorLocal = leerBorradorBitacoraLocal('calderas', cuentaId, turnoId, borradorBitacoraCalderas())
      const estadoLocal = useCapturas.getState().entradas[clave]?.borradorLocal
      poner(clave, { estado: 'error', ...(borradorLocal ? { borrador: borradorLocal, borradorLocal: estadoLocal === 'guardado' ? 'guardado' as const : 'recuperado' as const } : {}),
        mensaje: error instanceof Error ? error.message : 'No se pudo consultar el reporte técnico.' })
    }
  }
}
function turnoAutorizado(cuentaId: string, turnoId: string) {
  const t = useTurnoStore.getState()
  return cuentaActiva() === cuentaId && t.estadoCarga === 'listo' && t.cuentaId === cuentaId && t.area === 'calderas'
    && t.turno?.id === turnoId && t.turno.finalizado_en === null && t.turno.iniciado_por === cuentaId
    && !t.accionEnCurso && !t.solicitudPendiente
}

export function useReporteCalderas(cuentaId: string | null, turnoRecibido: string | null, habilitadoAnterior: boolean, activo = true) {
  const ventana = useVentanaReporte(cuentaId, 'calderas', turnoRecibido, activo)
  const turnoId = ventana.disponible ? ventana.contexto?.turnoId ?? null : turnoRecibido
  const habilitado = ventana.listo && (ventana.disponible ? ventana.puedeEditar : habilitadoAnterior)
  const entradas = useCapturas(s => s.entradas)
  // Un reintento pendiente conserva su turno original, incluso si el turno se cerró.
  const anterior = Object.entries(entradas).find(([k, e]) => cuentaId && k.startsWith(`${cuentaId}:`) && e.pendiente)
  const ultimo = Object.entries(entradas).filter(([k, e]) => cuentaId && k.startsWith(`${cuentaId}:`) && e.reporte).at(-1)
  const clave = cuentaActiva() === cuentaId && cuentaId ? anterior?.[0] ?? (turnoId ? `${cuentaId}:${turnoId}` : ultimo?.[0] ?? null) : null
  const datos = clave ? entradas[clave] ?? vacia : vacia
  const turnoConsultado = datos.pendiente?.turnoId ?? datos.reporte?.turnoId ?? turnoId
  useEffect(() => {
    if (clave && cuentaId && turnoConsultado && (useCapturas.getState().entradas[clave]?.estado ?? 'sin-consultar') === 'sin-consultar') {
      void consultar(clave, cuentaId, turnoConsultado)
    }
  }, [clave, cuentaId, turnoConsultado])
  const reporteServidor = ventana.contexto?.reporteId
  useEffect(() => {
    const estado = clave ? useCapturas.getState().entradas[clave] : undefined
    if (reporteServidor && clave && cuentaId && turnoConsultado && estado?.estado === 'listo'
      && !estado.reporte && !estado.guardando && !estado.pendiente) void consultar(clave, cuentaId, turnoConsultado)
  }, [clave, cuentaId, turnoConsultado, reporteServidor])

  async function guardar() {
    if (!clave || !cuentaId || !turnoConsultado || cuentaActiva() !== cuentaId) return
    const estado = useCapturas.getState().entradas[clave]
    if (!estado || estado.guardando || (estado.reporte && !estado.editando) || estado.estado !== 'listo') return
    if (!estado.pendiente && (!habilitado || !(ventana.disponible ? ventana.puedeEditar && ventana.contexto?.turnoId === turnoConsultado : turnoAutorizado(cuentaId, turnoConsultado)))) {
      poner(clave, { mensaje: 'Confirma tu turno activo de Calderas antes de guardar.' }); return
    }
    let envio: EnvioReporteCalderas
    try {
      const turnoActivo = useTurnoStore.getState().turno
      envio = estado.pendiente ?? { id: crypto.randomUUID(), cuentaId, turnoId: turnoConsultado, datos: prepararDatosCalderas(estado.borrador, estado.reporte?.borrador, turnoActivo?.id === turnoConsultado ? turnoActivo.turno : undefined), operativo: ventana.disponible,
        ...(estado.reporte ? { reporteId: estado.reporte.id, revisionEsperada: estado.reporte.revision, creadoEn: estado.reporte.creadoEn } : {}) }
    } catch (error) {
      poner(clave, { mensaje: error instanceof Error ? error.message : 'Revisa los campos del reporte.' }); return
    }
    const g = generacion
    poner(clave, { guardando: true, pendiente: envio, mensaje: null })
    try {
      const reporte = await limitado(signal => enviarReporteCalderas(envio, signal))
      if (sigue(cuentaId, g)) {
        eliminarBorradorBitacoraLocal('calderas', cuentaId, turnoConsultado)
        retirarBorradorReporte({ cuenta: cuentaId, area: 'calderas', turnoId: turnoConsultado })
        poner(clave, { guardando: false, pendiente: null, reporte, editando: false, borrador: reporte.borrador, borradorLocal: null,
          mensaje: 'Reporte técnico guardado. Solo Administración puede corregirlo.' })
        return true as const
      }
    } catch (error) {
      if (!sigue(cuentaId, g)) return
      if (error instanceof ErrorReporteCalderas && error.sinCambios && estado.reporte) {
        eliminarBorradorBitacoraLocal('calderas', cuentaId, turnoConsultado)
        poner(clave, { guardando: false, pendiente: null, editando: false, borrador: estado.reporte.borrador, borradorLocal: null,
          mensaje: 'No hay cambios para guardar.' })
        return 'sin-cambios' as const
      }
      const incierto = !(error instanceof ErrorReporteCalderas) || error.incierto
      poner(clave, { guardando: false, pendiente: incierto ? envio : null,
        mensaje: error instanceof Error ? error.message : 'No llegó la confirmación. Reintenta el envío original.' })
      // Si otra sesión ya guardó, recuperar el reporte autorizado sin sobrescribirlo.
      if (error instanceof ErrorReporteCalderas && error.conflicto) { await consultar(clave, cuentaId, turnoConsultado); poner(clave, { mensaje: error.message }) }
    }
  }
  const editable = !!clave && (!datos.reporte || datos.editando) && !datos.guardando && !datos.pendiente && datos.estado === 'listo' && habilitado
  const puedeRespaldar = editable && !datos.reporte && ventana.puedeEditar
  const turnoTipo = ventana.contexto?.turno
  useEffect(() => {
    if (!puedeRespaldar || !clave || !cuentaId || !turnoConsultado || !datos.porSincronizar) return
    const actual = useCapturas.getState().entradas[clave]
    if (actual?.porSincronizar) sincronizar(clave, cuentaId, turnoConsultado, actual.borrador, turnoTipo)
  }, [puedeRespaldar, clave, cuentaId, turnoConsultado, datos.porSincronizar, turnoTipo])
  const puedeEditar = !!datos.reporte && datos.estado === 'listo' && ventana.disponible && ventana.puedeEditar && !datos.guardando && !datos.pendiente
  const sinEnviar = JSON.stringify(datos.borrador) !== JSON.stringify(datos.reporte?.borrador ?? borradorBitacoraCalderas())
  const estadoDelReporte = ventana.estado && !habilitado && sinEnviar && !datos.pendiente && datos.borradorServidor !== 'guardado'
    ? `${ventana.estado} · Los cambios sin enviar no llegaron al servidor.` : ventana.estado
  return {
    ...datos, editable, puedeEditar, estadoDelReporte, unidadPresion: datos.reporte?.unidadCondensado ?? 'kg/cm²',
    mensaje: ventana.disponible && datos.mensaje?.includes('Solo Administración puede corregirlo.') ? null : datos.mensaje,
    editar: () => { if (clave && puedeEditar) poner(clave, { editando: true, mensaje: null }) },
    descartarBorrador: async () => {
      if (!clave || !cuentaId || !turnoConsultado || !datos.borradorLocal || datos.guardando || datos.pendiente) return
      const conflicto = datos.borradorServidor === 'conflicto'
      if (typeof window !== 'undefined' && !window.confirm(conflicto
        ? '¿Descartar los cambios locales y recuperar el borrador del servidor?' : '¿Descartar el borrador guardado?')) return
      if (conflicto) {
        retirarBorradorReporte({ cuenta: cuentaId, area: 'calderas', turnoId: turnoConsultado })
        eliminarBorradorBitacoraLocal('calderas', cuentaId, turnoConsultado)
        await consultar(clave, cuentaId, turnoConsultado)
        return
      }
      if (!datos.reporte && ventana.disponible) {
        const g = generacion
        const estado = await descartarBorradorReporte({ cuenta: cuentaId, area: 'calderas', turnoId: turnoConsultado })
        if (!sigue(cuentaId, g) || useCapturas.getState().entradas[clave]?.borrador !== datos.borrador) return
        if (estado !== 'guardado' && estado !== 'local') {
          poner(clave, { borradorServidor: estado, mensaje: 'No se pudo descartar el borrador del servidor.' })
          return
        }
      }
      eliminarBorradorBitacoraLocal('calderas', cuentaId, turnoConsultado)
      const actual = useCapturas.getState().entradas[clave]
      poner(clave, { borrador: actual?.reporte?.borrador ?? borradorBitacoraCalderas(), borradorLocal: null, borradorServidor: undefined, editando: false, mensaje: null })
    },
    puedeGuardar: !datos.guardando && datos.estado === 'listo' && (!!datos.pendiente || editable),
    cambiarBorrador: (cambio: (b: BorradorBitacoraCalderas) => BorradorBitacoraCalderas) => {
      if (clave && cuentaId && turnoConsultado && editable) {
        const borrador = cambio(useCapturas.getState().entradas[clave]?.borrador ?? borradorBitacoraCalderas())
        const version = versionBorradorReporte({ cuenta: cuentaId, area: 'calderas', turnoId: turnoConsultado })
        const guardado = guardarBorradorBitacoraLocal('calderas', cuentaId, turnoConsultado, borrador, version)
        poner(clave, { borrador, borradorLocal: guardado ? 'guardado' : 'error' })
        if (puedeRespaldar && datos.borradorServidor !== 'conflicto') {
          sincronizar(clave, cuentaId, turnoConsultado, borrador, turnoTipo)
        }
      }
    },
    guardar,
    actualizar: () => { if (clave && cuentaId && turnoConsultado) { ventana.actualizar(); void consultar(clave, cuentaId, turnoConsultado) } },
  }
}
