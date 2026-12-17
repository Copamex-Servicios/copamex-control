import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { Calendar, Download } from 'lucide-react'
import { consultarDiasTecnicos, consultarHorasCalderasMes, diasTecnicosPorPagina } from '../../lib/consultarConsolidadoTecnico'
import { fechaActualMexico } from '../../lib/bitacoraAdministrativa'
import { crearXlsxHorasCalderas } from '../../lib/horasCalderasMensual'
import { diasEnPeriodoTecnico, nombreAreaTecnica, nombreTurnoTecnico, seleccionarTecnicos, turnosConsolidado, validarConsolidado } from '../../lib/consolidadoTecnico'
import type { DiaTecnico } from '../../lib/consolidadoTecnico'
import { consultarTecnicoAdmin } from '../../lib/revisionTecnica'
import type { DetalleTecnicoAdmin, FilaTecnicaAdmin } from '../../lib/revisionTecnica'
import { exigirAdminRevision } from '../../lib/revisionCapturas'
import { descargarArchivo, descargarTecnicoDiario, prepararPdfTecnicoDiario } from '../../lib/exportarTecnicoDiario'
import { abrirSelectorMes } from '../../lib/selectorMes'
import type { FiltrosPlanta } from '../../lib/planta'
import type { AreaOperativa, TipoTurno } from '../../lib/tiposTurno'
import { supabase } from '../../lib/supabase'
import { DetalleReporteCalderasPlanta } from '../planta/DetalleReporteCalderasPlanta'
import { DetalleReportePTARPlanta } from '../planta/DetalleReportePTARPlanta'
import { PaginacionHistorial } from '../diseno/PaginacionHistorial'
import { CrearReporteTecnicoHistoricoDialogo } from './CrearReporteTecnicoHistoricoDialogo'
import './consolidadoTecnico.css'
import './controlesExportacion.css'

interface Props { cuenta: string; filtros: FiltrosPlanta; corregir: (fila: FilaTecnicaAdmin, iniciarEdicion?: boolean) => void }
const fecha = (s: string) => s.split('-').reverse().join('/')
const turnos = ['dia', 'tarde', 'noche'] as const satisfies readonly TipoTurno[]
const turnosEtiqueta: Record<TipoTurno, string> = { dia: 'Día', tarde: 'Tarde', noche: 'Noche' }

function turnoTerminado(fechaOperativa: string, turno: TipoTurno): boolean {
  const [anio, mes, dia] = fechaOperativa.split('-').map(Number)
  const fin = turno === 'dia' ? { dia, hora: 15, minuto: 1 }
    : turno === 'tarde' ? { dia, hora: 21, minuto: 1 }
      : { dia: dia + 1, hora: 7, minuto: 1 }
  const instanteFin = Date.UTC(anio, mes - 1, fin.dia, fin.hora, fin.minuto)
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())
  const valor = (tipo: string) => Number(partes.find(parte => parte.type === tipo)?.value)
  const instanteActual = Date.UTC(valor('year'), valor('month') - 1, valor('day'), valor('hour'), valor('minute'))
  return instanteActual >= instanteFin
}

function ExportarHorasCalderas({ cuenta }: { cuenta: string }) {
  const [mes, setMes] = useState(() => fechaActualMexico().slice(0, 7))
  const [exportando, setExportando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const peticion = useRef<AbortController | null>(null)
  const id = useId()
  const mesActual = fechaActualMexico().slice(0, 7)

  useEffect(() => () => { peticion.current?.abort(); peticion.current = null }, [cuenta])

  async function exportar() {
    if (peticion.current || !mes || mes > mesActual) return
    const control = new AbortController()
    const limite = window.setTimeout(() => control.abort(), 25000)
    peticion.current = control
    setError(null)
    setExportando(true)
    try {
      const datos = await consultarHorasCalderasMes(cuenta, mes, control.signal)
      control.signal.throwIfAborted()
      exigirAdminRevision(cuenta)
      const bytes = crearXlsxHorasCalderas(mes, datos)
      const contenido = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(contenido).set(bytes)
      descargarArchivo(new Blob([contenido], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Horas de calderas ${mes}.xlsx`)
    } catch (e) {
      if (peticion.current === control) setError(control.signal.aborted ? 'La consulta tardó demasiado. Intenta de nuevo.'
        : e instanceof Error ? e.message : 'No se pudo generar el Excel.')
    } finally {
      window.clearTimeout(limite)
      if (peticion.current === control) { peticion.current = null; setExportando(false) }
    }
  }

  return <section className="ct-horas-calderas" aria-labelledby={id}>
    <div className="ct-horas-opciones">
      <h2 id={id}>Horas en calderas</h2>
      <div className="admin-exportacion-periodo">
        <Calendar size={16} aria-hidden="true" />
        <input type="month" aria-label="Periodo de horas de Calderas" value={mes} max={mesActual} onClick={abrirSelectorMes}
          disabled={exportando} onChange={e => { setMes(e.currentTarget.value); setError(null) }} />
      </div>
      <button type="button" className="boton-primario admin-exportacion-boton" disabled={exportando || !mes || mes > mesActual}
        onClick={() => { void exportar() }}>
        <Download size={16} aria-hidden="true" />
        {exportando ? 'Generando Excel…' : 'Descargar Excel'}
      </button>
    </div>
    {error && <p className="mensaje-error" role="alert">{error}</p>}
  </section>
}

export function ConsolidadoReportesTecnicos({ cuenta, filtros, corregir }: Props) {
  const id = useId()
  const [vista, setVista] = useState<{ pagina: number; dias: DiaTecnico[] | null; error: string | null } | null>(null)
  const [diaAbierto, setDiaAbierto] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)
  const [pagina, setPagina] = useState(0)
  const [fechaIr, setFechaIr] = useState('')
  const totalDias = diasEnPeriodoTecnico(filtros.desde, filtros.hasta)
  const totalPaginas = Math.ceil(totalDias / diasTecnicosPorPagina)
  useEffect(() => {
    let vigente = true
    const control = new AbortController(), limite = window.setTimeout(() => control.abort(), 30000)
    void consultarDiasTecnicos(cuenta, filtros, control.signal, pagina)
      .then(dias => { if (vigente) setVista({ pagina, dias, error: null }) })
      .catch(e => { if (vigente) setVista({ pagina, dias: null, error: control.signal.aborted ? 'La consulta tardó demasiado. Vuelve a consultar.' : e instanceof Error ? e.message : 'No se pudieron consultar los reportes técnicos.' }) })
      .finally(() => window.clearTimeout(limite))
    return () => { vigente = false; control.abort(); window.clearTimeout(limite) }
  }, [cuenta, filtros, pagina, intento])
  const actual = vista?.pagina === pagina ? vista : null
  return <section className="panel-informacion consolidado-tecnico" aria-label="Bitácora de reportes técnicos">
    <div className="ct-encabezado">
      <label className="ct-ir-fecha">Ir a fecha<input type="date" min={filtros.desde} max={filtros.hasta} value={fechaIr}
        aria-label="Seleccionar fecha para ir a sus reportes técnicos" disabled={!actual?.dias}
        onChange={e => {
          const seleccionada = e.currentTarget.value
          setFechaIr(seleccionada)
          if (!seleccionada || seleccionada < filtros.desde || seleccionada > filtros.hasta) return
          const hasta = Date.parse(`${filtros.hasta}T12:00:00Z`)
          const elegida = Date.parse(`${seleccionada}T12:00:00Z`)
          if (!Number.isFinite(hasta) || !Number.isFinite(elegida)) return
          const diasAtras = Math.floor((hasta - elegida) / 86400000)
          setPagina(Math.floor(diasAtras / diasTecnicosPorPagina))
          setDiaAbierto(null)
        }} /></label>
      <ExportarHorasCalderas key={cuenta} cuenta={cuenta} />
    </div>
    {actual?.error ? <p className="mensaje-error" role="alert">{actual.error}</p> : !actual?.dias ? <p role="status">Consultando disponibilidad de los tres turnos…</p> : <>
      {actual.dias.length > 0 && <div className={`ct-lista-cabecera${filtros.area === 'todas' ? '' : ' ct-lista-una-area'}`} aria-hidden="true">
        <span>Fecha</span>{(filtros.area === 'todas' ? ['calderas', 'ptar'] as const : [filtros.area]).map(area => <span key={area}>{nombreAreaTecnica(area)}</span>)}<span />
      </div>}
      {actual.dias.map(dia => {
        const areas = filtros.area === 'todas' ? ['calderas', 'ptar'] as const : [filtros.area]
        const expandido = diaAbierto === dia.fecha
        const contenidoId = `${id}-dia-${dia.fecha}`
        return <section className="ct-dia" key={dia.fecha}>
          <div className={`ct-fila-dia${areas.length === 1 ? ' ct-fila-una-area' : ''}`}>
            <strong className="ct-fecha-dia">{fecha(dia.fecha)}</strong>
            {areas.map(area => {
              const cantidad = Object.keys(dia[area]).length
              return <span className="ct-indicador-area" key={area}>
                <span className="ct-conteo" aria-label={`${cantidad} de 3 reportes`}>{cantidad} de 3</span>
                <span className="ct-puntos" aria-hidden="true">{[0, 1, 2].map(i => <span className={i < cantidad ? 'ct-punto ct-punto-lleno' : 'ct-punto'} key={i} />)}</span>
              </span>
            })}
            <button className="ct-ver-dia" type="button" aria-expanded={expandido} aria-controls={contenidoId}
              onClick={() => setDiaAbierto(expandido ? null : dia.fecha)}>{expandido ? 'Ocultar' : 'Ver'}</button>
          </div>
          <div className="ct-contenido-dia" id={contenidoId} hidden={!expandido}>
            {expandido && <ContenidoDia cuenta={cuenta} dia={dia} filtros={filtros} corregir={corregir}
              actualizar={() => setIntento(n => n + 1)} />}
          </div>
        </section>
      })}
    </>}
    {totalPaginas > 0 && <PaginacionHistorial etiqueta="reportes técnicos por día" pagina={pagina}
      anterior={() => { setPagina(actualPagina => Math.max(0, actualPagina - 1)); setFechaIr(''); setDiaAbierto(null) }}
      siguiente={() => { setPagina(actualPagina => Math.min(totalPaginas - 1, actualPagina + 1)); setFechaIr(''); setDiaAbierto(null) }}
      hayAnterior={pagina > 0} haySiguiente={pagina + 1 < totalPaginas} cargando={!actual} />}
  </section>
}

export function ContenidoDia({ cuenta, dia, filtros, corregir, actualizar }: Omit<Props, 'filtros'> & { dia: DiaTecnico; filtros: FiltrosPlanta; actualizar: () => void }) {
  const inicial = filtros.area === 'todas' ? 'calderas' : filtros.area
  const [area, setArea] = useState<AreaOperativa>(inicial)
  const hayReportes = turnosConsolidado.some(t => !!dia[area][t])
  const [vista, setVista] = useState<{ id: string; detalle: DetalleTecnicoAdmin | null; error: string | null } | null>(null)
  const [consultaTurnos, setConsultaTurnos] = useState<{ clave: string; turnos: TipoTurno[] } | null>(null)
  const [errorConsultaTurnos, setErrorConsultaTurnos] = useState<{ clave: string; mensaje: string } | null>(null)
  const [altaTurno, setAltaTurno] = useState<TipoTurno | null>(null)
  const [intentoTurnos, setIntentoTurnos] = useState(0)
  const claveConsultaTurnos = `${dia.fecha}:${area}:${intentoTurnos}`
  const turnosExistentes = consultaTurnos?.clave === claveConsultaTurnos ? consultaTurnos.turnos : null
  const errorTurnos = errorConsultaTurnos?.clave === claveConsultaTurnos ? errorConsultaTurnos.mensaje : null
  const [exportando, setExportando] = useState(false), [errorExportacion, setErrorExportacion] = useState<string | null>(null)
  const [vistaPreviaPdf, setVistaPreviaPdf] = useState<{ url: string; blob: Blob; nombre: string } | null>(null)
  const [errorVistaPrevia, setErrorVistaPrevia] = useState<string | null>(null)
  const dialogoPdf = useRef<HTMLDialogElement>(null)
  const activo = useRef(false)
  const cache = useRef(new Map<string, DetalleTecnicoAdmin>())
  const consultas = useRef(new Map<string, Promise<DetalleTecnicoAdmin>>())
  const controles = useRef(new Set<AbortController>())
  useEffect(() => {
    const actuales = controles.current
    return () => { for (const c of actuales) c.abort() }
  }, [])
  useEffect(() => {
    let vigente = true
    const control = new AbortController(), limite = window.setTimeout(() => control.abort(), 20000)
    void (async () => {
      try {
        exigirAdminRevision(cuenta)
        const { data, error } = await supabase.from('turnos_operativos').select('turno')
          .eq('fecha_operativa', dia.fecha).eq('area', area).abortSignal(control.signal)
        if (error) throw error
        control.signal.throwIfAborted(); exigirAdminRevision(cuenta)
        if (!Array.isArray(data) || data.some(fila => !fila || !turnos.includes((fila as { turno: TipoTurno }).turno))) {
          throw new Error('La consulta devolvió turnos no reconocidos.')
        }
        if (vigente) setConsultaTurnos({
          clave: claveConsultaTurnos,
          turnos: [...new Set(data.map(fila => (fila as { turno: TipoTurno }).turno))],
        })
      } catch (e) {
        if (vigente) setErrorConsultaTurnos({
          clave: claveConsultaTurnos,
          mensaje: control.signal.aborted ? 'La consulta de turnos tardó demasiado. Reintenta para habilitar el alta.' : e instanceof Error ? e.message : 'No se pudo comprobar si ya existe un turno.',
        })
      } finally { window.clearTimeout(limite) }
    })()
    return () => { vigente = false; control.abort(); window.clearTimeout(limite) }
  }, [cuenta, dia.fecha, area, intentoTurnos, claveConsultaTurnos])
  useEffect(() => {
    const dialogo = dialogoPdf.current
    if (vistaPreviaPdf && dialogo && !dialogo.open) dialogo.showModal()
    return () => { if (vistaPreviaPdf) URL.revokeObjectURL(vistaPreviaPdf.url) }
  }, [vistaPreviaPdf])

  function cargar(fila: FilaTecnicaAdmin): Promise<DetalleTecnicoAdmin> {
    exigirAdminRevision(cuenta)
    const clave = `${fila.area}:${fila.id}`
    const guardado = cache.current.get(clave)
    if (guardado) return Promise.resolve(guardado)
    const consulta = consultas.current.get(clave)
    if (consulta) return consulta
    const control = new AbortController(), limite = window.setTimeout(() => control.abort(), 20000)
    controles.current.add(control)
    const peticion = consultarTecnicoAdmin(cuenta, fila, control.signal).then(detalle => {
      control.signal.throwIfAborted(); exigirAdminRevision(cuenta)
      validarConsolidado(dia.fecha, fila.area, [detalle])
      cache.current.set(clave, detalle)
      return detalle
    }).finally(() => { window.clearTimeout(limite); controles.current.delete(control); consultas.current.delete(clave) })
    consultas.current.set(clave, peticion)
    return peticion
  }

  async function ver(fila: FilaTecnicaAdmin, reintentar = false) {
    if (!reintentar && vista?.id === fila.id) { setVista(null); return }
    setVista({ id: fila.id, detalle: null, error: null })
    try {
      const detalle = await cargar(fila)
      setVista(v => v?.id === fila.id ? { id: fila.id, detalle, error: null } : v)
    } catch (e) { setVista(v => v?.id === fila.id ? { id: fila.id, detalle: null, error: e instanceof Error ? e.message : 'No se pudo consultar el reporte.' } : v) }
  }

  async function exportar(tipo: 'excel' | 'pdf') {
    if (activo.current) return
    activo.current = true; setExportando(true); setErrorExportacion(null)
    // Releer para exportar la revisión vigente, incluso tras una consulta previa.
    try {
      const control = new AbortController(), limite = window.setTimeout(() => control.abort(),30000)
      controles.current.add(control)
      let vigente: DiaTecnico | undefined
      try {
        const dias = await consultarDiasTecnicos(cuenta,{desde:dia.fecha,hasta:dia.fecha,area,turno:'todos'},control.signal)
        vigente = dias.find(d => d.fecha === dia.fecha)
      } finally { window.clearTimeout(limite); controles.current.delete(control) }
      if (!vigente) throw new Error('No se pudo comprobar la disponibilidad del día completo. Actualiza.')
      const filas = seleccionarTecnicos(vigente, area, turnosConsolidado)
      if (!filas.length) throw new Error('No hay reportes registrados para exportar este día.')
      for (const f of filas) cache.current.delete(`${f.area}:${f.id}`)
      const detalles = await Promise.all(filas.map(cargar))
      exigirAdminRevision(cuenta); validarConsolidado(dia.fecha, area, detalles)
      const disponibles = turnosConsolidado.filter(t => !!vigente[area][t])
      if (tipo === 'excel') descargarTecnicoDiario(dia.fecha, area, detalles, disponibles)
      else {
        const pdf = await prepararPdfTecnicoDiario(dia.fecha, area, detalles, disponibles, () => exigirAdminRevision(cuenta))
        const url = URL.createObjectURL(pdf.blob)
        setErrorVistaPrevia(null)
        setVistaPreviaPdf({ ...pdf, url })
      }
    } catch (e) { setErrorExportacion(e instanceof Error ? e.message : 'No se pudo preparar la exportación.') }
    finally { activo.current = false; setExportando(false) }
  }

  function descargarPrevia() {
    if (!vistaPreviaPdf) return
    try {
      exigirAdminRevision(cuenta)
      descargarArchivo(vistaPreviaPdf.blob, vistaPreviaPdf.nombre)
      dialogoPdf.current?.close()
    } catch (e) { setErrorVistaPrevia(e instanceof Error ? e.message : 'No se pudo descargar el PDF.') }
  }

  return <div className="ct-contenido" aria-busy={exportando}>
    <div className="ct-barra">
      <div className="ct-detalle-titulo">
      <label>Área<select aria-label={`Área del ${fecha(dia.fecha)}`} value={area} disabled={exportando} onChange={e => {
        const nueva = e.target.value as AreaOperativa
        setArea(nueva); setVista(null); setErrorExportacion(null)
      }}>{(filtros.area === 'todas' ? ['calderas', 'ptar'] as const : [filtros.area]).map(a => <option key={a} value={a}>{nombreAreaTecnica(a)}</option>)}</select></label></div>
      <div className="ct-acciones">
        <button type="button" className="boton-principal ct-excel" disabled={!hayReportes || exportando} onClick={() => { void exportar('excel') }}>Excel</button>
        <button type="button" className="boton-principal ct-pdf" disabled={!hayReportes || exportando} onClick={() => { void exportar('pdf') }}>PDF</button>
      </div>
    </div>
    {exportando && <p role="status">Preparando los reportes del día completo…</p>}
    {errorExportacion && <p role="alert" className="mensaje-error">{errorExportacion}</p>}
    <dialog ref={dialogoPdf} className="ct-vista-previa-pdf" aria-labelledby={`ct-pdf-titulo-${dia.fecha}-${area}`}
      onClose={() => { setVistaPreviaPdf(null); setErrorVistaPrevia(null) }} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
      {vistaPreviaPdf && <div className="ct-vista-previa-contenido">
        <header className="ct-vista-previa-cabecera"><div><h3 id={`ct-pdf-titulo-${dia.fecha}-${area}`}>Vista previa del PDF</h3><p>{vistaPreviaPdf.nombre}</p></div>
          <button type="button" className="boton-secundario" onClick={() => dialogoPdf.current?.close()}>Cerrar</button></header>
        <iframe src={vistaPreviaPdf.url} title={`Vista previa de ${vistaPreviaPdf.nombre}`} />
        {errorVistaPrevia && <p role="alert" className="mensaje-error">{errorVistaPrevia}</p>}
        <footer className="ct-vista-previa-acciones"><button type="button" className="boton-secundario" onClick={() => dialogoPdf.current?.close()}>Cancelar</button>
          <button type="button" className="boton-principal ct-pdf" onClick={descargarPrevia}>Descargar PDF</button></footer>
      </div>}
    </dialog>
    {errorTurnos && <div className="ct-turnos-error" role="alert"><span>{errorTurnos}</span><button type="button" className="boton-secundario" onClick={() => setIntentoTurnos(n => n + 1)}>Reintentar</button></div>}
    <div className="ct-turnos"><div className="ct-detalle-cabecera" aria-hidden="true"><span>Turno</span><span>Estado</span><span>Responsable / detalle</span><span>Acciones</span></div>{turnosConsolidado.map(turno => {
      const fila = dia[area][turno], abierto = !!fila && vista?.id === fila.id
      const existente = turnosExistentes?.includes(turno) ?? true
      const puedeAgregar = !fila && turnosExistentes !== null && !existente && turnoTerminado(dia.fecha, turno)
      const detalleId = `ct-${dia.fecha}-${area}-${turno}`
      return <Fragment key={turno}>
        <div className="ct-turno">
          <strong className="ct-turno-nombre">{nombreTurnoTecnico[turno]}</strong>
          <span className={`ct-estado-reporte ${fila ? 'ct-registrado' : 'ct-sin-reporte'}`}>{fila ? 'Registrado' : 'Sin reporte'}</span>
          <div className="ct-operador">{fila ? <><span>{fila.operador}</span>{fila.revision > 0 && <small>Revisión {fila.revision}</small>}</> : <span>No hay captura registrada</span>}</div>
          {fila ? <div className="ct-acciones"><button type="button" className="boton-secundario ct-icono-accion" aria-label={abierto ? `Ocultar reporte del turno ${nombreTurnoTecnico[turno]}` : `Ver reporte del turno ${nombreTurnoTecnico[turno]}`} title={abierto ? 'Ocultar reporte' : 'Ver reporte'} aria-expanded={abierto} aria-controls={detalleId} onClick={() => { void ver(fila) }}>
            {abierto ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 002.8 2.8"/><path d="M9.9 5.2A11.2 11.2 0 0121 12a11.7 11.7 0 01-3.1 4.2M6.2 6.2A11.4 11.4 0 003 12s3 7 9 7a9.3 9.3 0 003.2-.6"/></svg>
              : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 12s3.3-7 9.5-7 9.5 7 9.5 7-3.3 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="2.7"/></svg>}
          </button><button type="button" className="boton-secundario ct-icono-accion" aria-label={`Corrección administrativa del turno ${nombreTurnoTecnico[turno]}`} title="Corrección administrativa" disabled={exportando} onClick={() => corregir(fila, true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L8 18l-4 1 1-4z"/></svg>
          </button></div> : puedeAgregar ? <div className="ct-acciones"><button type="button" className="boton-secundario ct-icono-accion ct-alta-historica-abrir"
            aria-label={`Agregar reporte de ${area === 'calderas' ? 'Calderas' : 'PTAR'} del turno ${turnosEtiqueta[turno]} del ${fecha(dia.fecha)}`}
            title="Agregar reporte histórico" onClick={() => setAltaTurno(turno)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button></div> : <span className="ct-sin-acciones">—</span>}
        </div>
        {abierto && <div className="ct-detalle" id={detalleId}>
          {!vista.detalle ? vista.error ? <><p role="alert" className="mensaje-error">{vista.error}</p><button type="button" className="boton-secundario" onClick={() => { void ver(fila, true) }}>Reintentar detalle</button></> : <p role="status">Consultando reporte completo…</p>
            : vista.detalle.area === 'calderas' ? <div className="bc-panel"><DetalleReporteCalderasPlanta reporte={vista.detalle.reporte} /></div> : <div className="bpt-panel"><DetalleReportePTARPlanta reporte={vista.detalle.reporte} /></div>}
        </div>}
      </Fragment>
    })}</div>
    {altaTurno && turnosExistentes && <CrearReporteTecnicoHistoricoDialogo key={`${dia.fecha}:${area}:${altaTurno}`} cuenta={cuenta}
      fecha={dia.fecha} area={area} turnoInicial={altaTurno}
      turnosDisponibles={turnos.filter(t => !turnosExistentes.includes(t) && turnoTerminado(dia.fecha, t))}
      alCerrar={guardado => { setAltaTurno(null); if (guardado) { setIntentoTurnos(n => n + 1); actualizar() } }} />}
  </div>
}
