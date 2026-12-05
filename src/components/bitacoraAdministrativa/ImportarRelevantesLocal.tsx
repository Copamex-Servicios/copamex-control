import { useId, useRef, useState } from 'react'
import { ChartNoAxesColumn, Upload } from 'lucide-react'
import { Button } from '../diseno/Elementos'
import { exigirBitacora } from '../../lib/bitacoraAdministrativa'
import { consultarIndicadoresRelevantes, eliminarIndicadoresRelevantes, guardarIndicadoresRelevantes } from '../../lib/guardarIndicadoresRelevantes'
import type { IndicadoresGuardados } from '../../lib/guardarIndicadoresRelevantes'
import { clavesIndicadores, indicadoresMensuales, mostrarValorIndicador } from '../../lib/indicadoresMensualesRelevantes'
import type { importarIndicadoresWord } from '../../lib/importarIndicadoresRelevantes'

const mitad = Math.ceil(clavesIndicadores.length / 2)
const columnas = [clavesIndicadores.slice(0, mitad), clavesIndicadores.slice(mitad)]

export function ImportarRelevantesLocal({ mes }: { mes: string }) {
  const titulo = useId()
  const selector = useRef<HTMLInputElement>(null)
  const [estado, setEstado] = useState<{
    cargando?: boolean; error?: string; vista?: Awaited<ReturnType<typeof importarIndicadoresWord>>
    existente?: IndicadoresGuardados | null; revisionActual?: number | null
    guardado?: IndicadoresGuardados; mensaje?: string
  }>({})
  const vista = estado.vista
  const valores = vista?.valores ?? estado.guardado?.valores
  const valido = vista && !Object.keys(vista.errores).length && Object.values(vista.valores).some(v => v !== null)

  async function importar(archivo: File) {
    setEstado({ cargando: true })
    try {
      const cuenta = exigirBitacora(true).clave
      if (!/\.docx$/i.test(archivo.name)) throw new Error('Selecciona un documento .docx generado en Relevantes.')
      const { importarIndicadoresWord } = await import('../../lib/importarIndicadoresRelevantes')
      const vista = await importarIndicadoresWord(archivo, mes)
      if (exigirBitacora(true).clave !== cuenta) throw new Error('La cuenta cambió durante la importación.')
      if (Object.keys(vista.errores).length || Object.values(vista.valores).every(v => v === null)) {
        setEstado({ vista })
        return
      }
      setEstado({ vista, cargando: true })
      const { actual, revisionActual } = await consultarIndicadoresRelevantes(mes)
      setEstado({ vista, existente: actual, revisionActual })
    } catch (error) {
      setEstado(anterior => ({ ...anterior, cargando: false, error: error instanceof Error ? error.message : 'No se pudo leer el documento.' }))
    }
  }

  async function verGuardados() {
    setEstado({ cargando: true })
    try {
      const { actual } = await consultarIndicadoresRelevantes(mes)
      setEstado(actual ? { guardado: actual } : { mensaje: 'Este mes todavía no tiene indicadores guardados.' })
    } catch (error) {
      setEstado({ error: error instanceof Error ? error.message : 'No se pudieron consultar los indicadores.' })
    }
  }

  async function guardar() {
    if (!vista || !valido || estado.revisionActual === undefined || estado.cargando) return
    if (estado.existente && !window.confirm('Este mes ya tiene indicadores. ¿Quieres actualizar los valores capturados en este Word?')) return
    setEstado({ ...estado, cargando: true, error: undefined })
    try {
      const guardado = await guardarIndicadoresRelevantes(vista.periodo, vista.valores, estado.revisionActual)
      setEstado({ guardado, mensaje: 'Indicadores guardados.' })
    } catch (error) {
      setEstado({ ...estado, error: error instanceof Error ? error.message : 'No se pudo guardar el reporte.' })
    }
  }

  async function eliminar() {
    const guardado = estado.guardado
    if (!guardado || estado.cargando) return
    if (!window.confirm(`¿Eliminar todos los indicadores guardados de ${mes}? También se quitarán del comparativo del mes siguiente.`)) return
    setEstado({ guardado, cargando: true })
    try {
      await eliminarIndicadoresRelevantes(mes, guardado.revision)
      setEstado({ mensaje: 'Indicadores del mes eliminados.' })
    } catch (error) {
      setEstado({ guardado, error: error instanceof Error ? error.message : 'No se pudieron eliminar los indicadores.' })
    }
  }

  return <>
    <input ref={selector} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden
      onChange={evento => {
        const archivo = evento.currentTarget.files?.[0]
        evento.currentTarget.value = ''
        if (archivo) void importar(archivo)
      }} />
    <div className="ba-comandos-indicadores" role="group" aria-label="Reporte mensual">
      <button type="button" className="boton-secundario" disabled={estado.cargando} onClick={() => selector.current?.click()}>
        <Upload size={18} aria-hidden="true" /> Importar reporte
      </button>
      <button type="button" className="boton-secundario" disabled={estado.cargando} onClick={() => void verGuardados()}>
        <ChartNoAxesColumn size={18} aria-hidden="true" /> Indicadores
      </button>
    </div>
    {(estado.cargando || estado.error || estado.mensaje || valores) && <div className="ba-importar-local">
    {estado.cargando && <p role="status">Procesando indicadores…</p>}
    {estado.error && <p role="alert" className="mensaje-error">{estado.error}</p>}
    {estado.mensaje && <p role="status">{estado.mensaje}</p>}
    {(vista || estado.guardado) && <section className="ba-importar-vista" aria-labelledby={titulo}>
      <div className="ba-indicadores-titulo">
        <h3 id={titulo}>{vista ? 'Vista previa' : 'Indicadores guardados'}</h3>
        <span className="ba-indicadores-etiqueta">{mes}</span>
      </div>
      {vista && <p>{estado.existente
        ? 'Este mes ya tiene indicadores. Los campos sin capturar conservan el valor guardado.'
        : 'Revisa los valores antes de guardar.'}</p>}
      <div className="ba-indicadores-columnas">
        {columnas.map(claves => <dl key={claves[0]}>
          {claves.map(clave => {
            const { nombre, unidad } = indicadoresMensuales[clave]
            const valor = valores?.[clave]
            const error = vista?.errores[clave]
            const formato = valor == null ? '' : mostrarValorIndicador(clave, valor)
            return <div key={clave}>
              <dt>{nombre}{unidad && ` (${unidad})`}</dt>
              <dd className={valor?.startsWith('-') && !error ? 'ba-indicador-negativo' : undefined}>
                {error ? <span className="mensaje-error">{error}</span>
                  : valor == null ? <span className="ba-indicador-vacio">Sin capturar</span>
                  : clave === 'energia_sentido' ? <span className="ba-indicadores-etiqueta">{formato}</span>
                  : formato}
              </dd>
            </div>
          })}
        </dl>)}
      </div>
      <div className="ba-acciones">
        <button type="button" className="boton-secundario" disabled={estado.cargando} onClick={() => setEstado({})}>Cerrar</button>
        {vista && <button type="button" className="boton-principal"
          disabled={estado.cargando || !valido || estado.revisionActual === undefined} onClick={() => void guardar()}>
          Guardar
        </button>}
        {estado.guardado && <Button variante="danger" aria-label="Eliminar indicadores guardados"
          disabled={estado.cargando} onClick={() => void eliminar()}>
          Eliminar
        </Button>}
      </div>
    </section>}
    </div>}
  </>
}
