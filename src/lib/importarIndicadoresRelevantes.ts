import { abrirPartesRelevantes } from './leerPaqueteRelevantes'
import {
  clavesIndicadores, indicadoresComparativos, leerValorIndicador, marcaIndicadores, periodoAnterior, periodoMensualValido,
} from './indicadoresMensualesRelevantes'
import type { IndicadorMensual } from './indicadoresMensualesRelevantes'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const tipos = 'http://schemas.openxmlformats.org/package/2006/content-types'
const mimeDocx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
const hijo = (elemento: Element, nombre: string) =>
  Array.from(elemento.children).find(e => e.namespaceURI === word && e.localName === nombre)

function parsearXml(xml: string) {
  const resultado = new DOMParser().parseFromString(xml, 'application/xml')
  if (resultado.getElementsByTagNameNS('*', 'parsererror').length) throw new Error('El documento contiene XML inválido.')
  return resultado
}

export async function importarIndicadoresWord(archivo: Blob, periodoEsperado?: string) {
  const paquete = await abrirPartesRelevantes(archivo)
  const contenido = parsearXml(await paquete.leerXml('[Content_Types].xml'))
  const tipo = Array.from(contenido.getElementsByTagNameNS(tipos, 'Override')).find(e => e.getAttribute('PartName') === '/word/document.xml')
  if (tipo?.getAttribute('ContentType') !== mimeDocx) throw new Error('Sube un documento DOCX de Relevantes sin macros.')
  const documento = parsearXml(await paquete.leerXml('word/document.xml'))
  if (documento.documentElement.namespaceURI !== word || documento.documentElement.localName !== 'document') {
    throw new Error('El archivo no es un documento de Word compatible.')
  }
  const actual = new Map<IndicadorMensual, Element>()
  const anterior = new Map<IndicadorMensual, Element>()
  let periodo: string | undefined, comparativo: string | undefined
  for (const control of Array.from(documento.getElementsByTagNameNS(word, 'sdt'))) {
    const propiedades = hijo(control, 'sdtPr')
    const etiqueta = propiedades && hijo(propiedades, 'tag')?.getAttributeNS(word, 'val')
    if (!etiqueta?.startsWith('copamex.relevantes.')) continue
    const [marca, mes, lado, campo, sobrante] = etiqueta.split(':')
    const clave = campo as IndicadorMensual
    if (marca !== marcaIndicadores || sobrante !== undefined || !periodoMensualValido(mes ?? '')
      || (lado !== 'actual' && lado !== 'anterior') || !clavesIndicadores.includes(clave)
      || (lado === 'anterior' && !indicadoresComparativos.includes(clave))) {
      throw new Error('La plantilla o las etiquetas internas del reporte no son válidas.')
    }
    const mapa = lado === 'actual' ? actual : anterior
    if (mapa.has(clave)) throw new Error('Hay campos duplicados en el documento.')
    if (lado === 'actual') {
      if (periodo && periodo !== mes) throw new Error('El documento mezcla periodos de captura.')
      periodo = mes
    } else {
      if (comparativo && comparativo !== mes) throw new Error('El documento mezcla periodos comparativos.')
      comparativo = mes
    }
    mapa.set(clave, control)
  }
  if (!periodo || !comparativo || actual.size !== clavesIndicadores.length || anterior.size !== indicadoresComparativos.length) {
    throw new Error('El Word no tiene todos los controles de la plantilla mensual. Descarga una plantilla vigente de Relevantes.')
  }
  if (periodoAnterior(periodo) !== comparativo) throw new Error('El periodo comparativo no corresponde al mes anterior.')
  if (periodoEsperado && periodoEsperado !== periodo) throw new Error('El periodo del Word no coincide con el mes seleccionado.')

  const valores = {} as Record<IndicadorMensual, string | null>
  const errores: Partial<Record<IndicadorMensual, string>> = {}
  for (const clave of clavesIndicadores) {
    const control = actual.get(clave)!
    const campo = hijo(control, 'sdtContent')
    const propiedades = hijo(control, 'sdtPr')
    valores[clave] = null
    try {
      if (!campo || ['del', 'ins', 'moveFrom', 'moveTo', 'sdt', 'br', 'tab'].some(n => campo.getElementsByTagNameNS(word, n).length)) {
        throw new Error('El campo contiene saltos, controles anidados o cambios pendientes. Revísalo en Word.')
      }
      const vacioWord = propiedades && hijo(propiedades, 'showingPlcHdr')
      const texto = vacioWord ? '' : Array.from(campo.getElementsByTagNameNS(word, 't'), t => t.textContent ?? '').join('')
      valores[clave] = leerValorIndicador(clave, texto)
    } catch (e) { errores[clave] = e instanceof Error ? e.message : 'Revisa este indicador.' }
  }
  if (!errores.energia_sentido && !errores.energia_diferencia) {
    if (valores.energia_diferencia !== null && valores.energia_sentido === null) errores.energia_sentido = 'Indica el sentido de la diferencia.'
    if (valores.energia_sentido !== null && valores.energia_diferencia === null) errores.energia_diferencia = 'Captura la cantidad de la diferencia.'
  }
  return { periodo, valores, errores }
}
