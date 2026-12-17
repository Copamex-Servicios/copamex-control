import { jsPDF } from 'jspdf'
import type { AgrupacionMedicion, ConsumoMedicion, ModuloMedicion } from './historialMedicionesAdmin'

const volumen = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 })
const porcentaje = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 2 })
const nombreMes = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const soloMes = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' })

export function crearPdfHistorialMediciones(
  modulo: ModuloMedicion, mes: string, agrupacion: AgrupacionMedicion, consumos: ConsumoMedicion[],
): jsPDF {
  const anual = agrupacion === 'mes'
  const periodo = anual ? mes.slice(0, 4) : nombreMes.format(new Date(`${mes}-01T00:00:00Z`))
  const titulo = `${modulo === 'uf' ? 'Ultrafiltración' : 'Consumo de Pozos'} - ${periodo}`
  const filas = [
    modulo === 'uf'
      ? ['Día', 'Alimentado (m³)', 'Aceptado (m³)', 'Rechazado (m³)', 'Eficiencia (%)']
      : [anual ? 'Mes' : 'Día', 'Consumo Pozo 1 (m³)', 'Consumo Pozo 2 (m³)', 'Total (m³)'],
    ...consumos.map(fila => {
      const fecha = anual ? soloMes.format(new Date(`${fila.periodo}-01T00:00:00Z`)) : fila.periodo.split('-').reverse().join('/')
      const valores = [fecha, volumen.format(fila.consumo1), volumen.format(fila.consumo2)]
      if (modulo === 'pozos') return [...valores, volumen.format(fila.consumo1 + fila.consumo2)]
      return [...valores, volumen.format(fila.rechazo), fila.consumo1 === 0 ? 'No aplica' : porcentaje.format(fila.consumo2 / fila.consumo1)]
    }),
  ]
  return crearPdfTabla(titulo, filas)
}

function crearPdfTabla(titulo: string, filas: string[][]): jsPDF {
  const pdf = new jsPDF({ unit: 'pt', format: 'letter', compress: true })
  const margen = 40
  const ancho = pdf.internal.pageSize.getWidth() - 2 * margen
  const escala = 3
  const altoFila = 20
  const inicioTabla = 28
  const alto = inicioTabla + filas.length * altoFila + 1
  const lienzo = document.createElement('canvas')
  lienzo.width = ancho * escala
  lienzo.height = alto * escala
  const contexto = lienzo.getContext('2d')
  if (!contexto) throw new Error('No se pudo dibujar el PDF en este navegador.')
  // El navegador dibuja Arial local a 12 puntos en el PDF, sin distribuir el archivo de la fuente.
  contexto.scale(escala, escala)
  contexto.fillStyle = '#fff'
  contexto.fillRect(0, 0, ancho, alto)
  contexto.fillStyle = '#000'
  contexto.strokeStyle = '#000'
  contexto.lineWidth = 0.5
  contexto.font = 'bold 12px Arial, sans-serif'
  contexto.textBaseline = 'middle'
  contexto.fillText(titulo, 0, 8)

  const anchoColumna = (ancho - 1) / filas[0].length
  filas.forEach((fila, i) => {
    const y = inicioTabla + i * altoFila
    contexto.font = `${i === 0 ? 'bold ' : ''}12px Arial, sans-serif`
    fila.forEach((texto, columna) => {
      const x = 0.5 + columna * anchoColumna
      contexto.strokeRect(x, y, anchoColumna, altoFila)
      contexto.textAlign = i === 0 || columna === 0 ? 'left' : 'right'
      contexto.fillText(texto, x + (contexto.textAlign === 'left' ? 6 : anchoColumna - 6), y + altoFila / 2, anchoColumna - 12)
    })
  })
  pdf.addImage(lienzo, 'PNG', margen, margen, ancho, alto)
  return pdf
}
