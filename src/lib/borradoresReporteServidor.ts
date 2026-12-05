import { useAuthStore } from '../stores/authStore'
import { exigirCuentaReporte } from './reporteOperativo'
import { supabase } from './supabase'
import type { AreaOperativa } from './tiposTurno'

export type EstadoBorradorServidor = 'sincronizando' | 'guardado' | 'local' | 'error' | 'conflicto'
type Contexto = { cuenta: string; area: AreaOperativa; turnoId: string }
type Solicitud = { version: string; borrador: object | null; preparar: () => object | null }
type Cola = {
  contexto: Contexto
  version: string | null | undefined
  disponible?: boolean
  pendiente: Solicitud | null
  enviado: (Solicitud & { datos: object | null }) | null
  control: AbortController | null
  temporizador?: ReturnType<typeof setTimeout>
  enCurso?: Promise<EstadoBorradorServidor>
  avisar?: (estado: EstadoBorradorServidor) => void
}
const colas = new Map<string, Cola>()
const clave = ({ cuenta, area, turnoId }: Contexto) => `${cuenta}:${area}:${turnoId}`

function colaDe(contexto: Contexto) {
  const id = clave(contexto)
  let cola = colas.get(id)
  if (!cola) {
    cola = { contexto, version: undefined, pendiente: null, enviado: null, control: null }
    colas.set(id, cola)
  }
  return cola
}

export async function consultarBorradorReporte(contexto: Contexto, signal: AbortSignal, supervisor = false) {
  const { cuenta, area, turnoId } = contexto
  exigirCuentaReporte(cuenta, area, supervisor)
  const r = await supabase.rpc('consultar_borrador_reporte_tecnico', {
    p_area: area, p_turno_id: turnoId,
  }).abortSignal(signal)
  signal.throwIfAborted()
  exigirCuentaReporte(cuenta, area, supervisor)
  if (r.error?.code === 'PGRST202') return undefined
  if (r.error) throw new Error('No se pudo consultar el borrador guardado.')
  if (r.data === null) return null
  if (!r.data || typeof r.data.version !== 'string' || !/^[\da-f-]{36}$/i.test(r.data.version)
    || (r.data.borrador !== null && (!r.data.borrador || typeof r.data.borrador !== 'object' || Array.isArray(r.data.borrador)))) {
    throw new Error('El servidor devolvió un borrador inválido.')
  }
  return { version: r.data.version as string, borrador: r.data.borrador as unknown }
}

export async function cargarBorradorReporte(contexto: Contexto, signal: AbortSignal) {
  const remoto = await consultarBorradorReporte(contexto, signal)
  const cola = colaDe(contexto)
  if (!cola.pendiente && !cola.enviado && !cola.enCurso) {
    cola.disponible = remoto !== undefined
    cola.version = remoto?.version ?? null
  }
  return remoto
}

export function versionBorradorReporte(contexto: Contexto) {
  return colas.get(clave(contexto))?.version
}

function sincronizar(cola: Cola): Promise<EstadoBorradorServidor> {
  clearTimeout(cola.temporizador)
  if (cola.enCurso) return cola.enCurso
  if (!cola.pendiente && !cola.enviado) return Promise.resolve('local')
  const { cuenta, area, turnoId } = cola.contexto
  const control = new AbortController()
  cola.control = control
  const limite = setTimeout(() => control.abort(), 7000)
  async function ejecutar(): Promise<EstadoBorradorServidor> {
    try {
      if (cola.version === undefined) {
        const anterior = await consultarBorradorReporte(cola.contexto, control.signal)
        if (anterior === undefined) {
          cola.disponible = false
          cola.pendiente = null
          return 'local'
        }
        if (anterior) {
          cola.pendiente = null
          return 'conflicto'
        }
        cola.version = null
      }
      while (cola.pendiente || cola.enviado) {
        exigirCuentaReporte(cuenta, area)
        const nueva = cola.pendiente
        if (!cola.enviado && nueva) {
          cola.pendiente = null
          let datos: object | null = null
          // Los datos parciales se recuperan como borrador. Solo un formulario válido se envía.
          try { datos = nueva.preparar() } catch { /* Conservar incluso campos aún sin validar. */ }
          cola.enviado = { ...nueva, datos }
        }
        const envio = cola.enviado!
        const r = await supabase.rpc('guardar_borrador_reporte_tecnico', {
          p_area: area, p_turno_id: turnoId, p_version: envio.version, p_version_anterior: cola.version,
          p_borrador: envio.borrador, p_datos_envio: envio.datos,
        }).abortSignal(control.signal)
        control.signal.throwIfAborted()
        exigirCuentaReporte(cuenta, area)
        if (r.error?.code === 'PGRST202') cola.disponible = false
        if (r.error && ['PGRST202', '40001', '42501', '23505', '22023'].includes(r.error.code)) {
          cola.enviado = null
          cola.pendiente = null
          return r.error.code === 'PGRST202' ? 'local' : r.error.code === '40001' ? 'conflicto' : 'error'
        }
        if (r.error || r.data !== true) return 'error'
        cola.version = envio.version
        cola.enviado = null
      }
      return 'guardado'
    } catch {
      return 'error'
    }
  }
  cola.enCurso = ejecutar().then(estado => {
    if (colas.get(clave(cola.contexto)) === cola) cola.avisar?.(estado)
    return estado
  }).finally(() => {
    clearTimeout(limite)
    cola.control = null
    cola.enCurso = undefined
  })
  return cola.enCurso
}

export function programarBorradorReporte(contexto: Contexto, borrador: object, preparar: () => object, avisar: Cola['avisar']) {
  const cola = colaDe(contexto)
  if (cola.disponible === false) { avisar?.('local'); return }
  cola.avisar = avisar
  cola.pendiente = { version: crypto.randomUUID(), borrador, preparar }
  clearTimeout(cola.temporizador)
  avisar?.('sincronizando')
  cola.temporizador = setTimeout(() => { void sincronizar(cola) }, 1500)
}

export function descartarBorradorReporte(contexto: Contexto) {
  const cola = colaDe(contexto)
  if (cola.disponible === false) return Promise.resolve('local' as const)
  cola.pendiente = { version: crypto.randomUUID(), borrador: null, preparar: () => null }
  return sincronizar(cola)
}

export async function sincronizarAntesDeCerrarTurno(contexto: Contexto) {
  const cola = colas.get(clave(contexto))
  if (cola) await sincronizar(cola)
}

export function retirarBorradorReporte(contexto: Contexto) {
  const id = clave(contexto)
  const cola = colas.get(id)
  if (!cola) return
  colas.delete(id)
  clearTimeout(cola.temporizador)
  cola.control?.abort()
}

useAuthStore.subscribe(a => {
  for (const cola of colas.values()) {
    const { cuenta, area } = cola.contexto
    if (a.estado !== 'autenticado' || a.sesion?.user.id !== cuenta
      || !a.perfil?.activo || a.perfil.id !== cuenta || a.perfil.rol !== area) retirarBorradorReporte(cola.contexto)
  }
})
if (typeof window !== 'undefined') {
  const sincronizarPendientes = () => { for (const cola of colas.values()) void sincronizar(cola) }
  window.addEventListener('online', sincronizarPendientes)
  document.addEventListener('visibilitychange', sincronizarPendientes)
}
