import { areasBitacora, exigirBitacora, recuperarMesAdministrativo } from './bitacoraAdministrativa'
import type { AreaBitacora } from './bitacoraAdministrativa'
import type { PlantillaRelevantes } from './docxBitacoraAdministrativa'
import { descargarArchivo } from './exportarTecnicoDiario'
import { consultarIndicadoresRelevantes } from './guardarIndicadoresRelevantes'

export async function prepararWordBitacora(mes: string, area: AreaBitacora | 'todas', signal: AbortSignal) {
  const contexto = exigirBitacora(true)
  signal.throwIfAborted()
  const [reporte, respuesta, respuestaPlantilla, generador, indicadores] = await Promise.all([
    recuperarMesAdministrativo(mes, area, signal),
    fetch(new URL('../assets/plantillas/logo-relevantes.png', import.meta.url), { signal }),
    fetch(new URL('../assets/plantillas/relevantes.json', import.meta.url), { signal }),
    import('./docxBitacoraAdministrativa'),
    area === 'todas' ? consultarIndicadoresRelevantes(mes, true, signal) : undefined,
  ])
  if (!respuesta.ok) throw new Error('No se pudo cargar el logo COPAMEX. Reintenta.')
  if (!respuestaPlantilla.ok) throw new Error('No se pudo cargar la plantilla de Word. Reintenta.')
  const logo = new Uint8Array(await respuesta.arrayBuffer())
  const plantilla = await respuestaPlantilla.json() as PlantillaRelevantes
  signal.throwIfAborted()
  if (exigirBitacora(true).clave !== contexto.clave) throw new Error('La cuenta cambió durante la exportación.')
  const datos = indicadores ? { actual: indicadores.actual?.valores, anterior: indicadores.anterior?.valores } : undefined
  const bytes = generador.crearDocxBitacoraAdministrativa(reporte, logo, plantilla, datos)
  const buffer = new ArrayBuffer(bytes.byteLength); new Uint8Array(buffer).set(bytes)
  const nombreMes = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' })
    .format(new Date(`${mes}-01T12:00:00Z`))
  const sufijoArea = area === 'todas' ? '' : ` - ${areasBitacora[area]}`
  return { blob: new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    nombre: `Relevantes servicios ${nombreMes} ${mes.slice(0, 4)}${sufijoArea}.docx`, cuenta: contexto.clave }
}
export function descargarWordBitacora(archivo: Awaited<ReturnType<typeof prepararWordBitacora>>) {
  if (exigirBitacora(true).clave !== archivo.cuenta) throw new Error('La cuenta cambió antes de descargar el documento.')
  descargarArchivo(archivo.blob, archivo.nombre)
}
