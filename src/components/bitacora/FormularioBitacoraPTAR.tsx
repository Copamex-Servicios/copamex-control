import { useValidacionReporte } from '../../hooks/useValidacionReporte'
import { ReportesRelevantesOperadores } from './ReportesRelevantesOperadores'
import { GuardadoReporteTecnico } from './GuardadoReporteTecnico'
import { mayusculasNota } from '../../lib/notasOperativas'
import { CabeceraReporteTecnico } from './CabeceraReporteTecnico'
import { Fragment, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { bombasBitacoraPTAR, calcularHorasTanques56PTAR, destinosDescargaPTAR, duracionTurnoPTAR, esNivelTanqueFibrasPTAR, medicionesBitacoraPTAR, prensasBitacoraPTAR } from '../../lib/tiposBitacoraPTAR'
import type { EstadoAgitadorPTAR, EstadoPrensaPTAR, ModoBombaPTAR } from '../../lib/tiposBitacoraPTAR'
import type { TipoTurno } from '../../lib/tiposTurno'
import type { useReportePTAR } from '../../hooks/useReportePTAR'

const pestanas = [
  { nombre: 'Clarificador', titulo: 'Clarificador primario' },
  { nombre: 'DAF y bombas', titulo: 'DAF Chino y bombas' },
  { nombre: 'Flujos PTAR', titulo: 'Flujos PTAR' },
  { nombre: 'AIMSU y almacén', titulo: 'AIMSU y tanque de almacén' },
  { nombre: 'Prensas', titulo: 'Prensas de fin de turno' },
  { nombre: 'Historial', titulo: 'Historial de Bitácora' },
]
type CamposFormulario = Pick<ReturnType<typeof useReportePTAR>, 'borrador' | 'cambiarBorrador' | 'editable' | 'reporte'>
type NavegacionCompletarAdmin = { guardando: boolean; confirmado: boolean; incierto: boolean; guardar: () => void; cerrar: () => void; contenidoFinal?: ReactNode }
export function FormularioBitacoraPTAR({ captura, observaciones, nombresOperadores, turnoTipo, completarAdministracion, ocultarHistorial = false }: { captura: ReturnType<typeof useReportePTAR> | CamposFormulario; observaciones: ReactNode; nombresOperadores?: readonly string[]; turnoTipo?: TipoTurno; completarAdministracion?: NavegacionCompletarAdmin; ocultarHistorial?: boolean }) {
  const prefijo = useId()
  const { raiz: raizValidacion, faltas: faltasValidacion, revisar: revisarValidacion, alCambiar: actualizarValidacion } = useValidacionReporte()
  const [activo, setActivo] = useState(0)
  const tabsRef = useRef<HTMLDivElement>(null)
  const desplazarPendiente = useRef(false)
  function mostrarSeccion(indice: number) {
    desplazarPendiente.current = true
    setActivo(indice)
    if (indice === activo) desplazarASeccion()
  }
  function desplazarASeccion() {
    tabsRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    desplazarPendiente.current = false
  }
  useEffect(() => {
    if (!desplazarPendiente.current) return
    const frame = window.requestAnimationFrame(desplazarASeccion)
    return () => window.cancelAnimationFrame(frame)
  }, [activo])
  const { borrador, cambiarBorrador: setBorrador, editable: habilitado } = captura
  const pestanasVisibles = completarAdministracion || ocultarHistorial ? pestanas.slice(0, -1) : pestanas
  const operacion = 'guardar' in captura ? captura : null
  const ayudaGuardado = operacion?.guardando ? 'Esperando confirmación del servidor…' : captura.reporte ? null
    : operacion?.estado === 'cargando' ? 'Consultando el reporte técnico del turno…'
    : operacion?.pendiente ? 'El reintento comprueba el envío original; las ediciones posteriores no sustituyen sus datos.' : null
  function navegar(evento: KeyboardEvent<HTMLButtonElement>, indice: number) {
    let siguiente: number
    if (evento.key === 'ArrowRight') siguiente = (indice + 1) % pestanasVisibles.length
    else if (evento.key === 'ArrowLeft') siguiente = (indice - 1 + pestanasVisibles.length) % pestanasVisibles.length
    else if (evento.key === 'Home') siguiente = 0
    else if (evento.key === 'End') siguiente = pestanasVisibles.length - 1
    else return
    evento.preventDefault()
    mostrarSeccion(siguiente)
    evento.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[siguiente]?.focus({ preventScroll: true })
  }
  function campoMedicion(m: typeof medicionesBitacoraPTAR[number]) {
    const esNivel = esNivelTanqueFibrasPTAR(m.campo)
    return <label className="bpt-campo" key={m.campo} htmlFor={`${prefijo}-${m.campo}`}>
      <span>{m.nombre}</span>
      <span className="bpt-control bpt-con-unidad"><input aria-label={`${m.nombre} (${m.unidad})`} id={`${prefijo}-${m.campo}`} type="number" step="any" inputMode="decimal" disabled={!habilitado}
        min={esNivel ? 0 : undefined} max={esNivel ? 100 : undefined}
        data-reporte-opcional={esNivel && captura.reporte?.borrador.mediciones[m.campo] === '' ? true : undefined}
        value={borrador.mediciones[m.campo]} onChange={e => setBorrador(b => ({ ...b, mediciones: { ...b.mediciones, [m.campo]: e.target.value } }))} />
        <span className="bpt-unidad" aria-hidden="true">{m.unidad}</span></span>
    </label>
  }
  return <div ref={raizValidacion} onChangeCapture={actualizarValidacion} className="bpt-formulario">
    {operacion && <CabeceraReporteTecnico titulo="Bitácora de PTAR" estado={operacion.estadoDelReporte}
      puedeEditar={operacion.puedeEditar} editando={operacion.editando} editar={operacion.editar} />}
    {faltasValidacion.length > 0 && <p className="reporte-aviso-campos" role="alert">Completa todos los campos</p>}
    <div ref={tabsRef} className="bpt-tabs" role="tablist" aria-label="Secciones de Bitácora de PTAR">
      {pestanasVisibles.map((pestana, indice) => <button key={pestana.nombre} type="button" role="tab"
        id={`${prefijo}-tab-${indice}`} aria-controls={`${prefijo}-panel-${indice}`}
        aria-selected={activo === indice} tabIndex={activo === indice ? 0 : -1}
        onClick={() => mostrarSeccion(indice)} onKeyDown={e => navegar(e, indice)}>{pestana.nombre}</button>)}
    </div>
    {pestanas.map((pestana, indice) => <div className="bpt-seccion" role="tabpanel" key={pestana.nombre}
      id={`${prefijo}-panel-${indice}`} aria-labelledby={`${prefijo}-tab-${indice}`} hidden={activo !== indice} tabIndex={0}>
      <div className={`bpt-contenido${indice === 5 ? ' bpt-observaciones' : ''}`}><h3 className="bpt-titulo-seccion">{pestana.titulo}</h3>
        {indice < 4 && <div className="bpt-mediciones">
          {medicionesBitacoraPTAR.filter(m => m.seccion === indice && m.seccion !== 1).map(m => <Fragment key={m.campo}>
            {m.campo === 'setpoint_b13' && <label className="bpt-campo" htmlFor={`${prefijo}-agitador-9300`}><span>Agitador 9300</span>
              <select aria-label="Agitador 9300" id={`${prefijo}-agitador-9300`} disabled={!habilitado} value={borrador.estadoAgitador}
                onChange={e => setBorrador(b => ({ ...b, estadoAgitador: e.target.value as EstadoAgitadorPTAR }))}>
                <option value="">Selecciona</option>{['Servicio', 'Reserva', 'Mantenimiento'].map(v => <option key={v}>{v}</option>)}
              </select>
            </label>}
            {campoMedicion(m)}
          </Fragment>)}
          {indice === 1 && <div className="bpt-daf-destino-horas bpt-ancho">
            <fieldset className="bpt-descarga" disabled={!habilitado}>
              <legend>Destino principal del DAF Chino</legend>
              <div className="bpt-destinos">{destinosDescargaPTAR.map(destino => <label className="bpt-destino" key={destino}>
                <input type="radio" name={`${prefijo}-descarga-daf`} value={destino} checked={borrador.destinoDescarga === destino}
                  onChange={() => setBorrador(b => ({ ...b, destinoDescarga: destino }))} />
                <span>{destino}</span>
              </label>)}</div>
            </fieldset>
            <div className="bpt-mediciones bpt-horas-descarga">
              <label className="bpt-campo" htmlFor={`${prefijo}-horas-tanque-11`}>
                <span>Horas en tanque 11</span>
                <span className="bpt-control bpt-con-unidad"><input id={`${prefijo}-horas-tanque-11`} type="number" min="0" max={turnoTipo ? duracionTurnoPTAR(turnoTipo) : undefined} step="any" inputMode="decimal" required disabled={!habilitado}
                  value={borrador.horasDescarga.tanque11} onChange={e => setBorrador(b => ({ ...b, horasDescarga: { tanque11: e.target.value, tanques56: turnoTipo ? calcularHorasTanques56PTAR(turnoTipo, e.target.value) : b.horasDescarga.tanques56 } }))} />
                  <span className="bpt-unidad" aria-hidden="true">h</span></span>
              </label>
              <label className="bpt-campo" htmlFor={`${prefijo}-horas-tanques-5-6`}>
                <span>Horas en tanques 5 y 6</span>
                <span className="bpt-control bpt-con-unidad"><input id={`${prefijo}-horas-tanques-5-6`} aria-label="Horas calculadas en tanques 5 y 6" type="number" min="0" step="any" readOnly required disabled={!habilitado}
                  value={borrador.horasDescarga.tanques56} />
                  <span className="bpt-unidad" aria-hidden="true">h</span></span>
              </label>
            </div>
          </div>}
        </div>}
        {indice === 1 && <>
          <h4 className="bpt-subtitulo">Modo de operación de las bombas</h4>
          <div className="bpt-mediciones">{bombasBitacoraPTAR.map(bomba => <label className="bpt-campo" key={bomba} htmlFor={`${prefijo}-bomba-${bomba}`}>
            <span>Bomba {bomba}</span>
            <select aria-label={`Bomba ${bomba}`} id={`${prefijo}-bomba-${bomba}`} disabled={!habilitado} value={borrador.bombas[bomba]}
              onChange={e => setBorrador(b => ({ ...b, bombas: { ...b.bombas, [bomba]: e.target.value as ModoBombaPTAR } }))}>
              <option value="">Selecciona</option><option>Automático (A)</option><option>Manual (M)</option>
            </select>
          </label>)}
            <label className="bpt-campo" htmlFor={`${prefijo}-horas-bomba-p6`}>
              <span>Horas de operación de la bomba P6</span>
              <span className="bpt-control bpt-con-unidad"><input id={`${prefijo}-horas-bomba-p6`} type="number" min="0" step="any" inputMode="decimal" required disabled={!habilitado}
                value={borrador.horasBombaP6} onChange={e => setBorrador(b => ({ ...b, horasBombaP6: e.target.value }))} />
                <span className="bpt-unidad" aria-hidden="true">h</span></span>
            </label>
            {medicionesBitacoraPTAR.filter(m => m.seccion === 1).map(campoMedicion)}
          </div>
        </>}
        {indice === 4 && <div className="bpt-mediciones bpt-prensas">
          {prensasBitacoraPTAR.map(prensa => <div className="bpt-prensa" key={prensa}>
            <label className="bpt-campo" htmlFor={prefijo + '-prensa-' + prensa}>
              <span>Prensa {prensa}</span>
              <select aria-label={'Prensa ' + prensa} id={prefijo + '-prensa-' + prensa} disabled={!habilitado} value={borrador.prensas[prensa]}
                onChange={e => setBorrador(b => ({ ...b, prensas: { ...b.prensas, [prensa]: e.target.value as EstadoPrensaPTAR } }))}>
                <option value="">Selecciona</option>{['Servicio', 'Reserva', 'Mantenimiento'].map(v => <option key={v}>{v}</option>)}
              </select>
            </label>
            {prensa === 'Essity' && <label className="bpt-campo" htmlFor={prefijo + '-velocidad-' + prensa}>
              <span>Velocidad</span>
              <span className="bpt-control bpt-con-unidad"><input id={prefijo + '-velocidad-' + prensa} aria-label={'Velocidad de prensa ' + prensa + ' (m/min)'}
                type="number" min="0" step="any" inputMode="decimal" value={borrador.velocidadesPrensas?.[prensa] ?? ''}
                disabled={!habilitado || !!captura.reporte && !captura.reporte.borrador.reporteRelevante}
                onChange={e => setBorrador(b => ({ ...b, velocidadesPrensas: { ...b.velocidadesPrensas, [prensa]: e.target.value } }))} />
                <span className="bpt-unidad" aria-hidden="true">m/min</span></span>
            </label>}
          </div>)}
          <label className="bpt-campo bpt-ancho" htmlFor={`${prefijo}-comentario-prensas`}>
            <span>Motivo por el cual la prensa está parada</span>
            <textarea id={`${prefijo}-comentario-prensas`} rows={3} disabled={!habilitado} value={borrador.comentarioPrensas}
              onChange={e => setBorrador(b => ({ ...b, comentarioPrensas: mayusculasNota(e.target.value) }))} />
          </label>
          <ReportesRelevantesOperadores area="ptar" texto={borrador.reporteRelevante} reportes={borrador.reportesOperadores}
            nombres={nombresOperadores} historico={!!captura.reporte} habilitado={habilitado}
            obligatorio={!!operacion || !!captura.reporte?.borrador.reporteRelevante || !captura.reporte}
            cambiar={(reporteRelevante, reportesOperadores) => setBorrador(b => ({ ...b, reporteRelevante, ...(reportesOperadores ? { reportesOperadores } : {}) }))} />
        </div>}
        {indice === 5 && observaciones}
      </div>
    </div>)}
    {operacion?.mensaje && operacion.mensaje !== 'Reporte técnico registrado. Solo Administración puede corregirlo.' && <p className="bpt-ayuda" role={operacion.estado === 'error' || (!captura.reporte && !operacion.guardando) ? 'alert' : 'status'}>{operacion.mensaje}</p>}
    {operacion?.borradorLocal && <p className="bpt-ayuda" role="status">
      {operacion.borradorServidor === 'guardado' ? 'Borrador sincronizado.'
        : operacion.borradorServidor === 'sincronizando' ? 'Sincronizando borrador…'
        : operacion.borradorServidor === 'conflicto' ? 'Otra sesión cambió el borrador del servidor. Estos cambios no se sincronizaron.'
        : operacion.borradorServidor === 'error' ? 'No se pudo sincronizar el borrador.'
        : operacion.borradorLocal === 'guardado' ? 'Borrador guardado.'
        : operacion.borradorLocal === 'recuperado' ? 'Borrador recuperado.'
          : 'No se pudo guardar el borrador; guarda el reporte antes de salir.'}
      {' '}<button type="button" className="bc-descartar-borrador" disabled={operacion.guardando || !!operacion.pendiente}
        onClick={operacion.descartarBorrador}>Descartar</button>
    </p>}
    {completarAdministracion && <div className="co-pendiente-contenido-final" hidden={activo !== pestanasVisibles.length - 1}>{completarAdministracion.contenidoFinal}</div>}
    {(operacion || completarAdministracion) && activo < pestanasVisibles.length - 1 && <footer className="bpt-acciones"><span className="bpt-ayuda" id={`${prefijo}-guardado`} hidden={!ayudaGuardado}>{ayudaGuardado}</span>
      {completarAdministracion || activo < pestanasVisibles.length - 2 ? <button type="button" className="boton-primario" disabled={operacion?.guardando || completarAdministracion?.guardando}
        onClick={() => { mostrarSeccion(activo + 1); document.getElementById(`${prefijo}-tab-${activo + 1}`)?.focus({ preventScroll: true }) }}>Siguiente</button>
      : operacion ? <GuardadoReporteTecnico captura={operacion} descripcionId={`${prefijo}-guardado`} alIntentar={() => {
        if (operacion.pendiente) return true
        const faltas = revisarValidacion()
        if (faltas.length) {
          mostrarSeccion(faltas[0].seccion)
          window.requestAnimationFrame(() => faltas[0].campo.focus({ preventScroll: true }))
          return false
        }
        return true
      }} /> : null}
    </footer>}
    {completarAdministracion && activo === pestanasVisibles.length - 1 && <footer className="bpt-acciones bpt-acciones-admin-pendiente">
      <button type="button" className="boton-secundario" disabled={completarAdministracion.guardando} onClick={completarAdministracion.cerrar}>Cerrar</button>
      {!completarAdministracion.confirmado && <button type="button" className="boton-primario" disabled={completarAdministracion.guardando}
        onClick={() => { const faltas = revisarValidacion(); if (faltas.length) { mostrarSeccion(faltas[0].seccion); window.requestAnimationFrame(() => faltas[0].campo.focus({ preventScroll: true })); return } completarAdministracion.guardar() }}>
        {completarAdministracion.guardando ? 'Guardando…' : completarAdministracion.incierto ? 'Reintentar envío original' : 'Guardar reporte completo'}</button>}
    </footer>}
  </div>
}
