export const indicadoresMensuales = {
  uf_promedio: { nombre: 'Producción promedio de Ultrafiltración', unidad: 'm³/día', decimales: 2 },
  mezcla_ptar_pct: { nombre: 'Participación de PTAR', unidad: '%', decimales: 2 },
  mezcla_aimsu_pct: { nombre: 'Participación de AIMSU', unidad: '%', decimales: 2 },
  essity_colector: { nombre: 'Efluente ESSITY al colector', unidad: 'm³', decimales: 0 },
  agua_pemex: { nombre: 'Agua PEMEX', unidad: 'm³', decimales: 0 },
  agua_aimsu: { nombre: 'Agua AIMSU', unidad: 'm³', decimales: 0 },
  agua_pozo: { nombre: 'Agua de pozo', unidad: 'm³', decimales: 0 },
  agua_uf: { nombre: 'Agua de Ultrafiltración', unidad: 'm³', decimales: 0 },
  agua_ptar: { nombre: 'Agua PTAR', unidad: 'm³', decimales: 0 },
  agua_total: { nombre: 'Total de mezcla de agua', unidad: 'm³', decimales: 0 },
  ptar_colector_diario: { nombre: 'Efluente PTAR diario al colector', unidad: 'm³/día', decimales: 0 },
  aimsu_essity: { nombre: 'Agua industrial AIMSU a ESSITY', unidad: 'm³', decimales: 0 },
  vapor_costo: { nombre: 'Costo de generación de vapor', unidad: '$/Ton.', decimales: 2 },
  vapor_diario: { nombre: 'Generación diaria de vapor', unidad: 'Ton./día', decimales: 0 },
  vapor_impacto: { nombre: 'Impacto de generación de vapor', unidad: '$', decimales: 2 },
  gas_precio: { nombre: 'Precio del gas', unidad: '$/m³', decimales: 4 },
  energia_consumo: { nombre: 'Consumo de energía eléctrica', unidad: 'KW/día', decimales: 0 },
  energia_diferencia: { nombre: 'Diferencia de energía eléctrica', unidad: 'KW/día', decimales: 0 },
  energia_precio: { nombre: 'Precio promedio de energía eléctrica', unidad: '$/KW', decimales: 4 },
  energia_sentido: { nombre: 'Sentido de la diferencia eléctrica', unidad: '', decimales: null },
} as const

export type IndicadorMensual = keyof typeof indicadoresMensuales
export type IndicadoresMensuales = Partial<Record<IndicadorMensual, string | null>>
export const clavesIndicadores = Object.keys(indicadoresMensuales) as IndicadorMensual[]
export const marcaIndicadores = 'copamex.relevantes.v1'
export const indicadorPorLlenar = '--'
export const indicadoresComparativos = clavesIndicadores.filter(clave => ![
  'uf_promedio', 'mezcla_ptar_pct', 'mezcla_aimsu_pct', 'vapor_impacto', 'energia_diferencia', 'energia_sentido',
].includes(clave))
export const periodoMensualValido = (mes: string) => /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(mes)

export function periodoAnterior(mes: string): string {
  if (!periodoMensualValido(mes) || mes === '0001-01') throw new Error('El periodo mensual no es válido.')
  const [anio, numero] = mes.split('-').map(Number)
  return numero === 1 ? `${String(anio - 1).padStart(4, '0')}-12` : `${mes.slice(0, 4)}-${String(numero - 1).padStart(2, '0')}`
}

export function leerValorIndicador(clave: IndicadorMensual, texto: string): string | null {
  const { nombre, unidad, decimales } = indicadoresMensuales[clave]
  let valor = texto.trim().replaceAll('−', '-')
  if (unidad.startsWith('$')) valor = valor.replace(/^(-?)\s*\$\s*/, '$1').replace(/^(-)\s+/, '$1')
  if (!valor || valor === indicadorPorLlenar || valor === '__') return null
  if (clave === 'energia_sentido') {
    valor = valor.toLocaleLowerCase('es-MX')
    if (['incremento', 'decremento', 'sin cambio'].includes(valor)) return valor
    throw new Error(`${nombre}: escribe incremento, decremento o sin cambio.`)
  }
  if (unidad === '%') valor = valor.replace(/\s*%$/, '')
  const partes = /^(-?)(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:\.(\d+))?$/.exec(valor)
  if (!partes) throw new Error(`${nombre}: usa punto decimal y agrupaciones de miles válidas.`)
  const [, signo, entero, fraccion = ''] = partes
  const digitos = entero.replace(/[, \u00a0\u202f]/g, '').replace(/^0+(?=\d)/, '')
  if (digitos.length > 12 || fraccion.length > (decimales ?? 0) || (signo && clave !== 'vapor_impacto')) {
    throw new Error(`${nombre}: revisa el signo, la cantidad o los decimales permitidos.`)
  }
  if (unidad === '%' && (Number(digitos) > 100 || (digitos === '100' && /[1-9]/.test(fraccion)))) {
    throw new Error(`${nombre}: el porcentaje debe estar entre 0 y 100.`)
  }
  return `${signo && /[1-9]/.test(digitos + fraccion) ? '-' : ''}${digitos}${fraccion ? '.' + fraccion : ''}`
}

export function mostrarValorIndicador(clave: IndicadorMensual, valor: string | null | undefined): string {
  const normal = leerValorIndicador(clave, valor ?? '')
  if (normal === null || clave === 'energia_sentido') return normal ?? ''
  const [entero, fraccion] = normal.split('.')
  const decimales = indicadoresMensuales[clave].decimales ?? 0
  const precision = indicadoresMensuales[clave].unidad === '%' ? (fraccion?.length ?? 0) : decimales
  const agrupado = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return agrupado + (precision ? '.' + (fraccion ?? '').padEnd(precision, '0') : '')
}
