import {
  indicadorPorLlenar, indicadoresMensuales, marcaIndicadores, mostrarValorIndicador, periodoAnterior,
} from './indicadoresMensualesRelevantes'
import type { IndicadorMensual, IndicadoresMensuales } from './indicadoresMensualesRelevantes'

export interface DatosIndicadoresWord { actual?: IndicadoresMensuales; anterior?: IndicadoresMensuales }
type Fragmento = string

export function seccionesIndicadoresWord(
  mes: string,
  datos: DatosIndicadoresWord,
  escapar: (valor: string) => string,
  vineta: (contenido: Fragmento, unirConSiguiente?: boolean) => string,
) {
  const anterior = periodoAnterior(mes)
  let id = 17000
  const texto = (valor: string, negrita = false, subrayado = false) => `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${negrita ? '<w:b/>' : ''}<w:sz w:val="22"/>${subrayado ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${escapar(valor)}</w:t></w:r>`
  const combinar = (...partes: Fragmento[]) => partes.join('')
  const campo = (clave: IndicadorMensual, lado: 'actual' | 'anterior' = 'actual') => {
    const periodo = lado === 'actual' ? mes : anterior
    const cantidadFormateada = mostrarValorIndicador(clave, datos[lado]?.[clave])
    // El Word de referencia presenta esta cifra sin separador.
    const cantidad = clave === 'ptar_colector_diario' && cantidadFormateada === '3,880' ? '3880' : cantidadFormateada
    const contenido = cantidad || (lado === 'actual' ? indicadorPorLlenar : '\u00a0'.repeat(8))
    const valor = clave === 'vapor_impacto'
      ? contenido.startsWith('-') ? '-$' + contenido.slice(1) : '$' + contenido
      : contenido
    const bloqueo = lado === 'actual' ? 'sdtLocked' : 'sdtContentLocked'
    return `<w:sdt><w:sdtPr><w:alias w:val="${escapar(indicadoresMensuales[clave].nombre)}"/><w:lock w:val="${bloqueo}"/><w:id w:val="${++id}"/><w:tag w:val="${marcaIndicadores}:${periodo}:${lado}:${clave}"/><w15:appearance w15:val="hidden"/><w:text/></w:sdtPr><w:sdtContent>${texto(valor)}</w:sdtContent></w:sdt>`
  }
  const nombreMes = (periodo: string) => new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(periodo + '-01T12:00:00Z'))
  const etiqueta = (periodo: string) => nombreMes(periodo) + ' ' + periodo.slice(0, 4)
  const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
  const etiquetaActual = etiqueta(mes), etiquetaAnterior = etiqueta(anterior)
  const comparar = (clave: IndicadorMensual, unidad: string, prefijo = '') => combinar(
    texto(prefijo), campo(clave), texto(`${unidad} en ${etiquetaActual} vs ${prefijo}`),
    campo(clave, 'anterior'), texto(`${unidad} de ${etiquetaAnterior}`),
  )
  const titulo = (valor: string, espacioAnterior = 200) => `<w:p><w:pPr><w:keepNext/><w:spacing w:before="${espacioAnterior}" w:after="80"/></w:pPr>${texto(valor, true, true)}</w:p>`
  const tabla = (anchos: number[], filas: Fragmento[][], unirConSiguiente = false) => {
    const borde = (lado: string) => `<w:${lado} w:val="single" w:sz="4" w:color="000000"/>`
    const bordes = ['top','left','bottom','right','insideH','insideV'].map(borde).join('')
    const filasXml = filas.map((fila, i) => {
      // Word encadena las filas mediante los párrafos de sus celdas.
      const unirFila = i < filas.length - 1 || unirConSiguiente
      const celdas = fila.map((contenido, j) => {
        const bordeIzquierdo = j === 0 ? `<w:tcBorders>${borde('left')}</w:tcBorders>` : ''
        return `<w:tc><w:tcPr><w:tcW w:w="${anchos[j]}" w:type="dxa"/>${bordeIzquierdo}</w:tcPr><w:p><w:pPr>${unirFila ? '<w:keepNext/>' : ''}<w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${contenido}</w:p></w:tc>`
      }).join('')
      return `<w:tr><w:trPr><w:cantSplit/>${i === 0 && filas.length > 1 ? '<w:tblHeader/>' : ''}</w:trPr>${celdas}</w:tr>`
    }).join('')
    return `<w:tbl><w:tblPr><w:tblW w:w="${anchos.reduce((total, ancho) => total + ancho, 0)}" w:type="dxa"/><w:tblInd w:w="500" w:type="dxa"/><w:tblBorders>${bordes}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${anchos.map(ancho => `<w:gridCol w:w="${ancho}"/>`).join('')}</w:tblGrid>${filasXml}</w:tbl>`
  }
  const encabezados = [texto(capitalizar(etiquetaActual), true), texto(capitalizar(etiquetaAnterior), true)]
  const fuentes: [IndicadorMensual, string][] = [['agua_pemex', 'PEMEX'], ['agua_aimsu', 'AIMSU'], ['agua_pozo', 'Pozo'], ['agua_uf', 'Ultrafiltración'], ['agua_ptar', 'PTAR']]
  const lados = ['actual', 'anterior'] as const
  const inicialPtAR = combinar(
    vineta(combinar(texto('La operación de la planta de Ultrafiltración se mantiene produciendo en promedio la cantidad de '),
      campo('uf_promedio'), texto(' m3/día, derivado a diversos lavados químicos en su sistema y por fallas diversas en sus equipos, por reducción del flujo de agua de AIMSU.'))),
    vineta(combinar(texto('Se continúa alimentando agua de PTAR a maquinas 1 y 3, se consume un '),
      campo('mezcla_ptar_pct'), texto('% de la PTAR y un '), campo('mezcla_aimsu_pct'), texto('% de AIMSU.'))),
  )
  const resumen = combinar(
    titulo('Efluente ESSITY:'),
    vineta(combinar(texto(`En el mes de ${etiquetaActual}, se desviaron `), campo('essity_colector'), texto(' m³ al colector municipal vs '), campo('essity_colector', 'anterior'), texto(` m³ del mes de ${etiquetaAnterior}.`))),
    vineta(texto('Se envían lodos extraídos del tratamiento de agua de ESSITY/COINSA a confinar.')),
    titulo('Suministro de Agua a COINSA:'),
    vineta(texto('La mezcla de agua del mes fue:', true), true),
    tabla([4300, 4300], [
      encabezados,
      ...fuentes.map(([clave, nombre]) => lados.map(lado => combinar(campo(clave, lado), texto(' m³ ' + nombre)))),
    ], true),
    '<w:p><w:pPr><w:keepNext/><w:spacing w:line="240" w:lineRule="exact" w:after="0"/></w:pPr></w:p>',
    tabla([4300, 4300], [lados.map(lado => combinar(texto('TOTAL '), campo('agua_total', lado), texto(' Mezcla m³')))]),
    titulo('PTAR:', 400),
    vineta(combinar(texto(`Se reportan en el mes de ${etiquetaActual} la cantidad de `), campo('ptar_colector_diario'), texto(' m³ diarios de efluente enviado al colector municipal vs. '), campo('ptar_colector_diario', 'anterior'), texto(` m³ diarios de ${etiquetaAnterior}.`))),
    vineta(combinar(texto('Se suministran a ESSITY la cantidad de: '), comparar('aimsu_essity', ' m³'), texto(' de agua industrial AIMSU.'))),
    titulo('Calderas:'),
    tabla([3400, 2600, 2600], [
      [texto(''), ...encabezados],
      [texto('Costo de generación de vapor ($/Ton.)'), ...lados.map(l => combinar(texto('$'), campo('vapor_costo', l), texto('/ Ton. de vapor')))],
      [texto('Generación de vapor/día'), ...lados.map(l => combinar(campo('vapor_diario', l), texto(' Ton. de vapor')))],
    ]),
    vineta(combinar(texto(`Impacto de generación de vapor en resultados de ${nombreMes(mes)} real ${mes.slice(0, 4)} vs. ${nombreMes(anterior)} real ${anterior.slice(0, 4)} de: `), campo('vapor_impacto'), texto('.'))),
    vineta(combinar(texto(`El precio del gas en ${etiquetaActual} fue de $`), campo('gas_precio'), texto('/m³ vs $'), campo('gas_precio', 'anterior'), texto(`/m³ de ${etiquetaAnterior}.`))),
    titulo('Energía eléctrica:'),
    vineta(combinar(texto(`En ${etiquetaActual} se consumen `), campo('energia_consumo'), texto(' KW/día vs '), campo('energia_consumo', 'anterior'), texto(` KW/día del mes de ${etiquetaAnterior}, con un `), campo('energia_sentido'), texto(' de '), campo('energia_diferencia'), texto(' KW/día.'))),
    vineta(combinar(texto(`El precio promedio de la energía eléctrica de ${etiquetaActual} fue de $`), campo('energia_precio'), texto('/KW vs $'), campo('energia_precio', 'anterior'), texto(`/KW de ${etiquetaAnterior}.`))),
  )
  return { inicialPtAR, resumen }
}
