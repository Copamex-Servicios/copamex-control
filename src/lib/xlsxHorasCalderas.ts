import { crearPaqueteOffice } from './paqueteOffice.ts'
import { calderasConHoras } from './tiposBitacoraCalderas.ts'
import type { ResumenHorasCalderasMes } from './horasCalderasMensual.ts'

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relaciones = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const relacionesPaquete = 'http://schemas.openxmlformats.org/package/2006/relationships'
const tipoXlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const servicio = ['B', 'C', 'D', 'E']
const precalentamiento = ['K', 'L', 'M', 'N']
const estilo = { dato: 1, fecha: 2, titulo: 3, total: 4, parcial: 5, etiqueta: 6, final: 7 }
const xml = (texto: string) => texto.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const fila = (n: number, celdas: string[], alto?: number) =>
  `<row r="${n}"${alto ? ` ht="${alto}" customHeight="1"` : ''}>${celdas.join('')}</row>`
const texto = (ref: string, valor: string, s = estilo.titulo) =>
  `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${xml(valor)}</t></is></c>`
const numero = (ref: string, valor: number | null, s = estilo.dato) =>
  `<c r="${ref}" s="${s}">${valor === null ? '' : `<v>${Number(valor.toPrecision(15))}</v>`}</c>`
function formula(ref: string, expresion: string, valor: number | null, s = estilo.total) {
  const tipo = valor === null ? ' t="str"' : ''
  const cache = valor === null ? '' : Number(valor.toPrecision(15))
  return `<c r="${ref}" s="${s}"${tipo}><f>${expresion}</f><v>${cache}</v></c>`
}
const resumen = (ref: string, rango: string, valor: number | null, divisor = '', s = estilo.total) =>
  formula(ref, `IF(COUNT(${rango})=0,"",SUM(${rango})${divisor})`, valor, s)

const borde = `<border>${['left', 'right', 'top', 'bottom'].map(lado => `<${lado} style="thin"><color rgb="FF000000"/></${lado}>`).join('')}<diagonal/></border>`
const fuente = (nombre: string, talla: number, negrita = false, color = 'FF000000') =>
  `<font>${negrita ? '<b/>' : ''}<sz val="${talla}"/><color rgb="${color}"/><name val="${nombre}"/></font>`
const xf = (fuenteId: number, formato: number, centrado = false, ajuste = false) =>
  `<xf numFmtId="${formato}" fontId="${fuenteId}" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"${centrado ? ' horizontal="center"' : ''}${ajuste ? ' wrapText="1"' : ''}/></xf>`
const normal = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'
const estilos = `<styleSheet xmlns="${ns}">
  <numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy&quot; *&quot;"/></numFmts>
  <fonts count="4">${fuente('Aptos Narrow', 11)}${fuente('Arial', 12, true)}${fuente('Aptos Narrow', 11, true)}${fuente('Aptos Narrow', 11, true, 'FFFF0000')}</fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${borde}</borders>
  <cellStyleXfs count="1">${normal}</cellStyleXfs>
  <cellXfs count="8">${normal}${xf(0, 0)}${xf(0, 164)}${xf(1, 0, true)}${xf(2, 2, true)}${xf(0, 165)}${xf(2, 0, false, true)}${xf(3, 2, true)}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

export function escribirXlsxHorasCalderas(datos: ResumenHorasCalderasMes): Uint8Array {
  const ultimo = datos.filas.length + 2, total = ultimo + 1, porCaldera = total + 1, final = total + 3
  const rangoDias = (col: string) => `${col}3:${col}${ultimo}`
  const conParciales = datos.filas.some(dia => dia.parcial)
  const columnas = calderasConHoras.map(c => c.nombre.toUpperCase())
  const cabecera = (fecha: string, letras: string[]) => [texto(fecha + '2', 'FECHA'), ...letras.map((l, i) => texto(l + '2', columnas[i]))]
  const filas = [
    fila(1, [texto('A1', 'HORAS TRABAJADAS CALDERAS'), ...servicio.map(col => numero(col + '1', null, estilo.titulo)),
      texto('J1', 'HORAS TRABAJADAS CALDERAS PRECALENTAMIENTO'), ...precalentamiento.map(col => numero(col + '1', null, estilo.titulo))], 18),
    fila(2, [...cabecera('A', servicio), ...cabecera('J', precalentamiento)], 17),
    ...datos.filas.map((dia, i) => {
      const n = i + 3, serial = dia.fecha.getTime() / 86400000 + 25569
      const fecha = dia.parcial ? estilo.parcial : estilo.fecha
      return fila(n, [numero('A' + n, serial, fecha), ...servicio.map((col, j) => numero(col + n, dia.servicio[j])),
        numero('J' + n, serial, fecha), ...precalentamiento.map((col, j) => numero(col + n, dia.precalentamiento[j]))])
    }),
    fila(total, [texto('A' + total, 'TOTAL', estilo.etiqueta),
      ...servicio.map((col, i) => resumen(col + total, rangoDias(col), datos.servicio[i])),
      texto('J' + total, 'TOTAL', estilo.etiqueta),
      ...precalentamiento.map((col, i) => formula(col + total, `SUM(${rangoDias(col)})`, datos.precalentamiento[i] ?? 0))]),
    fila(porCaldera, [texto('A' + porCaldera, 'TOTAL POR CALDERA', estilo.etiqueta),
      ...servicio.map((col, i) => resumen(col + porCaldera, `${col}${total},${precalentamiento[i]}${porCaldera}`, datos.porCaldera[i])),
      texto('J' + porCaldera, 'EQUIVALENTE (÷12)', estilo.etiqueta),
      ...precalentamiento.map((col, i) => resumen(col + porCaldera, rangoDias(col), datos.equivalentes[i], '/12'))], 28),
    fila(final, [texto('A' + final, 'TOTAL FINAL', estilo.etiqueta),
      resumen('B' + final, `B${porCaldera}:E${porCaldera}`, datos.total, '', estilo.final)]),
  ]
  if (conParciales) filas.push(fila(final + 1, [texto('A' + (final + 1), '* Captura parcial', 0)]))
  const hoja = `<worksheet xmlns="${ns}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
    <dimension ref="A1:N${conParciales ? final + 1 : final}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews>
    <sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="5" width="14" customWidth="1"/>
    <col min="6" max="9" width="8" customWidth="1"/><col min="10" max="10" width="16" customWidth="1"/><col min="11" max="14" width="14" customWidth="1"/></cols>
    <sheetData>${filas.join('')}</sheetData><mergeCells count="2"><mergeCell ref="A1:E1"/><mergeCell ref="J1:N1"/></mergeCells>
    <pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="1"/>
    </worksheet>`
  return crearPaqueteOffice([
    ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipoXlsx}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${tipoXlsx}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipoXlsx}.styles+xml"/></Types>`],
    ['_rels/.rels', `<Relationships xmlns="${relacionesPaquete}"><Relationship Id="rId1" Type="${relaciones}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${ns}" xmlns:r="${relaciones}"><bookViews><workbookView/></bookViews><sheets><sheet name="Horas de calderas" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${relacionesPaquete}"><Relationship Id="rId1" Type="${relaciones}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relaciones}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', hoja],
    ['xl/styles.xml', estilos],
  ])
}
