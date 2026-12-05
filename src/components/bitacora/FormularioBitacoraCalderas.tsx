import { useValidacionReporte } from '../../hooks/useValidacionReporte'
import { GuardadoReporteTecnico } from './GuardadoReporteTecnico'
import { ReportesRelevantesOperadores } from './ReportesRelevantesOperadores'
import { mayusculasNota } from '../../lib/notasOperativas'
import { CabeceraReporteTecnico } from './CabeceraReporteTecnico'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { equiposCalderas, pilasCalderas, equiposAguaCalderas, esCalderaConHoras, estadosCalderaConHoras, estadosEquipoCalderas } from '../../lib/tiposBitacoraCalderas'
import type { CampoCalderas, EstadoCalderas, EstadoCompresor, EstadoUFBitacora } from '../../lib/tiposBitacoraCalderas'
import { duracionTurnoCalderas, estadoConHoras, estadoConOpcionHoras, tieneHorasCaldera } from '../../lib/horasCalderas'
import type { TipoTurno } from '../../lib/tiposTurno'
import type { useReporteCalderas } from '../../hooks/useReporteCalderas'

const pestanas = [
  { nombre: 'Calderas', titulo: 'Calderas y bombas' },
  { nombre: 'Condensado', titulo: 'Condensado y ósmosis' },
  { nombre: 'Ultrafiltración', titulo: 'Ultrafiltración' },
  { nombre: 'Compresores', titulo: 'Compresores' },
  { nombre: 'Pilas', titulo: 'Pilas de suministro' },
  { nombre: 'Agua y pozos', titulo: 'Agua potable y pozos' },
  { nombre: 'Historial', titulo: 'Historial de Bitácora' },
]
function Apartado({ indice, activo, prefijo, children }: { indice: number; activo: number; prefijo: string; children: ReactNode }) {
  return <div className="bc-seccion" role="tabpanel" id={`${prefijo}-panel-${indice}`}
    aria-labelledby={`${prefijo}-tab-${indice}`} hidden={activo !== indice} tabIndex={0}>
    <div className="bc-contenido"><h3 className="bc-titulo-seccion">{pestanas[indice].titulo}</h3>{children}</div></div>
}
type CamposFormulario = Pick<ReturnType<typeof useReporteCalderas>, 'borrador' | 'cambiarBorrador' | 'editable' | 'reporte' | 'unidadPresion'>
type NavegacionCompletarAdmin = { guardando: boolean; confirmado: boolean; incierto: boolean; guardar: () => void; cerrar: () => void; contenidoFinal?: ReactNode }
export function FormularioBitacoraCalderas({ captura, turnoTipo, observaciones, nombresOperadores, completarAdministracion, ocultarHistorial = false }: { captura: ReturnType<typeof useReporteCalderas> | CamposFormulario; turnoTipo?: TipoTurno; observaciones: ReactNode; nombresOperadores?: readonly string[]; completarAdministracion?: NavegacionCompletarAdmin; ocultarHistorial?: boolean }) {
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
  function medir(campo: CampoCalderas, valor: string) {
    setBorrador(b => ({ ...b, mediciones: { ...b.mediciones, [campo]: valor } }))
  }
  function medicion(campo: CampoCalderas, nombre: string, unidad: string) {
    return <label className="bc-campo" htmlFor={`${prefijo}-${campo}`}><span>{nombre}</span>
      <span className="bc-control-unidad"><input aria-label={`${nombre} (${unidad})`} id={`${prefijo}-${campo}`} type="number" step="any" inputMode="decimal" value={borrador.mediciones[campo]}
        disabled={!habilitado} onChange={e => medir(campo, e.target.value)} /><span className="bc-unidad" aria-hidden="true">{unidad}</span></span></label>
  }
  return <div ref={raizValidacion} onChangeCapture={actualizarValidacion} className="bc-formulario">
    {operacion && <CabeceraReporteTecnico titulo="Bitácora de Calderas" estado={operacion.estadoDelReporte}
      puedeEditar={operacion.puedeEditar} editando={operacion.editando} editar={operacion.editar} />}
    {faltasValidacion.length > 0 && <p className="reporte-aviso-campos" role="alert">Completa todos los campos</p>}
    <div ref={tabsRef} className="bc-tabs" role="tablist" aria-label="Secciones de Bitácora de Calderas">
      {pestanasVisibles.map((pestana, indice) => <button key={pestana.titulo} type="button" role="tab"
        id={`${prefijo}-tab-${indice}`} aria-controls={`${prefijo}-panel-${indice}`}
        aria-selected={activo === indice} tabIndex={activo === indice ? 0 : -1}
        onClick={() => mostrarSeccion(indice)} onKeyDown={e => navegar(e, indice)}>
        <span>{pestana.nombre}</span>
      </button>)}
    </div>
    <Apartado indice={0} activo={activo} prefijo={prefijo}>
      {captura.reporte?.versionFormato === 1 && <p className="bc-ayuda" id={`${prefijo}-unidades`}>Reporte del formato anterior: Sulzer y condensado se registraron en PSI. Los valores no se convierten.</p>}
      <div className="bc-grupos-equipos">
      {[{ nombre: 'Calderas', equipos: equiposCalderas.slice(0, 4) }, { nombre: 'Bombas Sulzer', equipos: equiposCalderas.slice(4) }].map(grupo =>
        <fieldset disabled={!habilitado} className="bc-equipos" key={grupo.nombre}><legend>{grupo.nombre}</legend>
        <div className={`bc-equipo bc-equipo-encabezado${grupo.nombre === 'Calderas' ? ' bc-solo-estado' : ''}`} aria-hidden="true">
          <span>Equipo</span><span>Estado</span>
          {grupo.nombre === 'Calderas' && captura.reporte?.versionFormato !== 1
            ? <div className="bc-horas-caldera"><span>Horas en servicio</span><span>Precalentamiento</span></div>
            : grupo.nombre !== 'Calderas' && <span>Presión ({captura.unidadPresion})</span>}
        </div>
        {grupo.equipos.map(equipo => {
          const id = equipo.id, estadoActual = borrador.equipos[id].estado
          const caldera = esCalderaConHoras(id), admiteHoras = caldera && captura.reporte?.versionFormato !== 1
          const horas = caldera ? borrador.horasCalderas[id] : undefined
          const horasAnteriores = caldera ? captura.reporte?.borrador.horasCalderas[id] : undefined
          const estadoPasivo = estadoConOpcionHoras(estadoActual)
          const cambiarHoras = (campo: 'servicio' | 'precalentamiento', valor: string) => {
            if (!esCalderaConHoras(id)) return
            setBorrador(b => {
              const actual = b.horasCalderas[id]
              const base = estadoPasivo && !actual.registrar ? { servicio: '0', precalentamiento: '0' } : actual
              return { ...b, horasCalderas: { ...b.horasCalderas, [id]: { ...base, [campo]: valor, registrar: true } } }
            })
          }
          return <div className={`bc-equipo${caldera ? ' bc-solo-estado' : ''}`} role="group" aria-label={equipo.nombre} key={equipo.id}>
          <h3>{equipo.nombre}</h3>
          <label className="bc-campo" htmlFor={`${prefijo}-${equipo.id}-estado`}><span className="bc-sr">Estado</span>
            <select aria-label={`Estado de ${equipo.nombre}`} id={`${prefijo}-${equipo.id}-estado`} value={borrador.equipos[equipo.id].estado}
              onChange={e => {
                const estado = e.target.value as EstadoCalderas
                setBorrador(b => {
                  const historial = esCalderaConHoras(id) ? b.horasCalderas[id] : undefined
                  const conservarHoras = historial && estadoConHoras(b.equipos[id].estado) && estadoConOpcionHoras(estado)
                    && tieneHorasCaldera(historial)
                  return { ...b,
                    ...(conservarHoras ? { horasCalderas: { ...b.horasCalderas, [id]: {
                      servicio: historial.servicio || '0', precalentamiento: historial.precalentamiento || '0', registrar: true,
                    } } } : {}),
                    equipos: { ...b.equipos, [equipo.id]: {
                  estado,
                  presion: equipo.id.startsWith('sulzer_')
                    ? estado === 'Reserva' || estado === 'Mantenimiento' ? '0'
                      : estado === 'Servicio' && b.equipos[equipo.id].estado === 'Servicio' ? b.equipos[equipo.id].presion : ''
                    : b.equipos[equipo.id].presion,
                } } }
                })
              }}>
              <option value="">Selecciona</option>{(admiteHoras ? estadosCalderaConHoras : estadosEquipoCalderas).map(v => <option key={v} value={v}>{admiteHoras && v === 'Servicio' ? 'En servicio' : v}</option>)}
            </select></label>
          {equipo.id.startsWith('sulzer_') && <label className="bc-campo" htmlFor={`${prefijo}-${equipo.id}-presion`}><span className="bc-sr">Presión</span>
            <span className="bc-control-unidad"><input aria-label={`Presión de ${equipo.nombre}, ${captura.unidadPresion}`} id={`${prefijo}-${equipo.id}-presion`} type="number" step="any" inputMode="decimal" aria-describedby={captura.reporte?.versionFormato === 1 ? `${prefijo}-unidades` : undefined}
              disabled={!habilitado || borrador.equipos[equipo.id].estado !== 'Servicio'}
              value={borrador.equipos[equipo.id].presion} onChange={e => setBorrador(b => ({ ...b, equipos: { ...b.equipos, [equipo.id]: { ...b.equipos[equipo.id], presion: e.target.value } } }))} /><span className="bc-unidad" aria-hidden="true">{captura.unidadPresion}</span></span>
          </label>}
          {admiteHoras && horas && <div className="bc-horas-caldera">
            {([['servicio', 'Horas en servicio'], ['precalentamiento', 'Horas en precalentamiento']] as const).map(([campo, etiqueta]) =>
              <label className="bc-campo" key={campo}><span>{etiqueta}</span>
                <span className="bc-control-unidad"><input type="number" min="0" max={turnoTipo ? duracionTurnoCalderas[turnoTipo] : 10} step="any" inputMode="decimal"
                  aria-label={`${equipo.nombre} · ${etiqueta} (h)`} disabled={!habilitado || !estadoActual}
                  value={estadoPasivo && !horas.registrar ? horasAnteriores?.[campo] ?? (captura.reporte ? '' : '0') : horas[campo]}
                  required={!!estadoActual && (estadoPasivo ? horas.registrar
                    : !captura.reporte || estadoActual === 'Precalentamiento' || tieneHorasCaldera(horas))}
                  onChange={e => cambiarHoras(campo, e.target.value)} /><span className="bc-unidad" aria-hidden="true">h</span></span>
              </label>)}
          </div>}
        </div>})}
      </fieldset>)}
      </div>
    </Apartado>
    <Apartado indice={1} activo={activo} prefijo={prefijo}><div className="bc-mediciones">
      {medicion('nivel_condensado', 'Nivel del tanque de condensado', '%')}
      {medicion('presion_432', 'Bomba de condensado 432 · Presión', captura.unidadPresion)}
      {medicion('presion_433', 'Bomba de condensado 433 · Presión', captura.unidadPresion)}
      {medicion('presion_422', 'Bomba de ósmosis 422 · Presión', 'PSI')}
      {medicion('presion_424', 'Bomba de ósmosis 424 · Presión', 'PSI')}
      {medicion('flujo_osmosis', 'Flujo de ósmosis', 'GPM')}
      {medicion('dureza_total_ppm', 'Dureza total', 'PPM')}
    </div></Apartado>
    <Apartado indice={2} activo={activo} prefijo={prefijo}><div className="bc-mediciones">
      {medicion('flujo_uf', 'Flujo de entrada', 'm³/h')}{medicion('nivel_rotoplas', 'Nivel del Rotoplas de entrada', '%')}
      <label className="bc-campo" htmlFor={`${prefijo}-uf-estado`}><span>Estado de la UF</span>
        <select aria-label="Estado de la UF" id={`${prefijo}-uf-estado`} disabled={!habilitado} value={borrador.estadoUF}
          onChange={e => setBorrador(b => ({ ...b, estadoUF: e.target.value as EstadoUFBitacora }))}>
          <option value="">Selecciona</option>{['Servicio', 'Alarmada (F/S)', 'Lavado'].map(v => <option key={v}>{v}</option>)}
        </select></label>
      <label className="bc-campo bc-ancho" htmlFor={`${prefijo}-uf-comentarios`}><span>Comentarios relevantes de Ultrafiltración</span>
        <textarea id={`${prefijo}-uf-comentarios`} rows={3} disabled={!habilitado} value={borrador.comentariosUF}
          onChange={e => setBorrador(b => ({ ...b, comentariosUF: mayusculasNota(e.target.value) }))} /></label>
    </div></Apartado>
    <Apartado indice={3} activo={activo} prefijo={prefijo}><div className="bc-mediciones">
      {(['1', '2', '3', '4'] as const).map(n => <label className="bc-campo" key={n} htmlFor={`${prefijo}-compresor-${n}`}><span>Compresor {n} · Estado</span>
        <select aria-label={`Estado de Compresor ${n}`} id={`${prefijo}-compresor-${n}`} disabled={!habilitado} value={borrador.compresores[n]}
          onChange={e => setBorrador(b => ({ ...b, compresores: { ...b.compresores, [n]: e.target.value as EstadoCompresor } }))}>
          <option value="">Selecciona</option>{['Servicio', 'Preparado', 'Mantenimiento'].map(v => <option key={v}>{v}</option>)}
        </select></label>)}
      {medicion('presion_aire', 'Presión general de aire', 'kg/cm²')}
      <label className="bc-campo bc-ancho" htmlFor={`${prefijo}-compresores-comentarios`}><span>Comentarios de Compresores (opcional)</span>
        <textarea id={`${prefijo}-compresores-comentarios`} rows={3} maxLength={4000} placeholder="Si no hay comentarios, se guardará NA."
          disabled={!habilitado || !!captura.reporte && (captura.reporte.versionFormato === 1 || !captura.reporte.borrador.reporteRelevante)}
          value={borrador.comentariosCompresores ?? ''}
          onChange={e => setBorrador(b => ({ ...b, comentariosCompresores: mayusculasNota(e.target.value) }))} /></label>
    </div></Apartado>
    <Apartado indice={4} activo={activo} prefijo={prefijo}><fieldset className="bc-pilas" disabled={!habilitado}><legend className="bc-sr">Niveles, bombas y presiones</legend>
      {pilasCalderas.map(pila => <div className={pila.capturaBombaYPresion ? "bc-pila" : "bc-pila bc-pila-solo-nivel"} key={pila.id}><h3>{pila.nombre}</h3>
        {([{ campo: 'nivel', titulo: 'Nivel', unidad: '%', tipo: 'number' }, { campo: 'bomba', titulo: 'Bomba', unidad: '#', tipo: 'text' },
          { campo: 'presion', titulo: 'Presión', unidad: pila.unidadPresion, tipo: 'number' }] as const).filter(c => c.campo === 'nivel' || pila.capturaBombaYPresion).map(c =>
          <label className="bc-campo" key={c.campo} htmlFor={`${prefijo}-${pila.id}-${c.campo}`}><span>{c.titulo}</span>
            {c.campo === 'bomba' ? <select aria-label={`${pila.nombre} · Bomba`} id={`${prefijo}-${pila.id}-bomba`} value={borrador.pilas[pila.id].bomba}
              onChange={e => setBorrador(b => ({ ...b, pilas: { ...b.pilas, [pila.id]: { ...b.pilas[pila.id], bomba: e.target.value } } }))}>
              <option value="">Selecciona</option>
              {borrador.pilas[pila.id].bomba && !pila.bombas.some(bomba => bomba === borrador.pilas[pila.id].bomba) &&
                <option value={borrador.pilas[pila.id].bomba} disabled>{borrador.pilas[pila.id].bomba}</option>}
              {pila.bombas.map(bomba => <option key={bomba} value={bomba}>{bomba}</option>)}
            </select> : <span className="bc-control-unidad"><input aria-label={`${pila.nombre} · ${c.titulo} (${c.unidad})`} id={`${prefijo}-${pila.id}-${c.campo}`} type={c.tipo} step="any"
              inputMode={c.tipo === 'number' ? 'decimal' : undefined} value={borrador.pilas[pila.id][c.campo]}
              onChange={e => setBorrador(b => ({ ...b, pilas: { ...b.pilas, [pila.id]: { ...b.pilas[pila.id], [c.campo]: e.target.value } } }))} /><span className="bc-unidad" aria-hidden="true">{c.unidad}</span></span>}
          </label>)}
      </div>)}
    </fieldset>
      <label className="bc-campo bc-ancho" htmlFor={prefijo + '-pilas-comentarios'}><span>Comentarios relevantes de Pilas de suministro</span>
        <textarea id={prefijo + '-pilas-comentarios'} rows={3} maxLength={4000}
          disabled={!habilitado || !!captura.reporte && (captura.reporte.versionFormato === 1 || !captura.reporte.borrador.reporteRelevante)} value={borrador.comentariosPilas ?? ''}
          onChange={e => setBorrador(b => ({ ...b, comentariosPilas: mayusculasNota(e.target.value) }))} /></label>
    </Apartado>
    <Apartado indice={5} activo={activo} prefijo={prefijo}><div className="bc-mediciones">
      {medicion('nivel_agua_potable', 'Nivel de tanques de agua potable', '%')}
    </div>
      {captura.reporte?.versionFormato === 1 && <p className="bc-ayuda bc-servicio-ayuda">Estos equipos no se capturaban en el formato anterior.</p>}
      <div className="bc-servicios">{[{ titulo: 'Bombas de agua potable', equipos: equiposAguaCalderas.slice(0, 2) },
        { titulo: 'Pozos en servicio', equipos: equiposAguaCalderas.slice(2) }].map(g =>
        <fieldset key={g.titulo} disabled={!habilitado || captura.reporte?.versionFormato === 1} className="bc-servicio-grupo"><legend>{g.titulo}</legend>
          {g.equipos.map(e => <label key={e.id} className="bc-servicio-opcion">
            <input type="checkbox" aria-label={`${e.nombre} en servicio`} checked={borrador.servicioAgua[e.id]}
              onChange={evento => { const marcado = evento.target.checked; setBorrador(b => ({ ...b, servicioAgua: { ...b.servicioAgua, [e.id]: marcado } })) }} />
            <span>{e.nombre}</span>
          </label>)}
        </fieldset>)}</div>
      <ReportesRelevantesOperadores area="calderas" texto={borrador.reporteRelevante} reportes={borrador.reportesOperadores}
        nombres={nombresOperadores} historico={!!captura.reporte} obligatorio={!!operacion || !!captura.reporte?.borrador.reporteRelevante || !captura.reporte}
        habilitado={habilitado && captura.reporte?.versionFormato !== 1}
        cambiar={(reporteRelevante, reportesOperadores) => setBorrador(b => ({ ...b, reporteRelevante, ...(reportesOperadores ? { reportesOperadores } : {}) }))} />
    </Apartado>
    <Apartado indice={6} activo={activo} prefijo={prefijo}>{observaciones}</Apartado>
    {operacion?.mensaje && operacion.mensaje !== 'Reporte técnico registrado. Solo Administración puede corregirlo.' && <p className="bc-ayuda" role={operacion.estado === 'error' || (!captura.reporte && !operacion.guardando) ? 'alert' : 'status'}>{operacion.mensaje}</p>}
    {operacion?.borradorLocal && <p className="bc-ayuda" role="status">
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
    {(operacion || completarAdministracion) && activo < pestanasVisibles.length - 1 && <footer className="bc-acciones"><span className="bc-ayuda" id={`${prefijo}-guardado`} hidden={!ayudaGuardado}>{ayudaGuardado}</span>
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
    {completarAdministracion && activo === pestanasVisibles.length - 1 && <footer className="bc-acciones bc-acciones-admin-pendiente">
      <button type="button" className="boton-secundario" disabled={completarAdministracion.guardando} onClick={completarAdministracion.cerrar}>Cerrar</button>
      {!completarAdministracion.confirmado && <button type="button" className="boton-primario" disabled={completarAdministracion.guardando}
        onClick={() => { const faltas = revisarValidacion(); if (faltas.length) { mostrarSeccion(faltas[0].seccion); window.requestAnimationFrame(() => faltas[0].campo.focus({ preventScroll: true })); return } completarAdministracion.guardar() }}>
        {completarAdministracion.guardando ? 'Guardando…' : completarAdministracion.incierto ? 'Reintentar envío original' : 'Guardar reporte completo'}</button>}
    </footer>}
  </div>
}
