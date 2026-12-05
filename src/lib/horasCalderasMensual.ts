import { calderasConHoras } from './tiposBitacoraCalderas.ts'
import { escribirXlsxHorasCalderas } from './xlsxHorasCalderas.ts'

export function fechasMesCalderas(mes: string): string[] {
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error('Selecciona un mes válido.')
  const dias = Array.from({ length: 31 }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)
  return dias.filter(dia => new Date(dia + 'T00:00:00Z').toISOString().startsWith(mes))
}

export function resumenHorasCalderasMes(mes: string, respuesta: unknown) {
  const dias = fechasMesCalderas(mes), fechas = new Set(dias)
  const lecturas = new Map<string, { servicio: number; precalentamiento: number; turnos: number }>()
  if (!Array.isArray(respuesta)) throw new Error('La consulta de horas de Calderas no devolvió un resultado válido.')
  for (const fila of respuesta) {
    const fecha = fila?.fecha_operativa, equipo = fila?.equipo
    const id = `${fecha}:${equipo}`
    const valores = [fila?.servicio, fila?.precalentamiento, fila?.turnos_capturados]
    const [servicio, precalentamiento, turnos] = valores.map(Number)
    if (!fechas.has(fecha) || !calderasConHoras.some(c => c.id === equipo) || lecturas.has(id)
      || valores.some(v => (typeof v !== 'number' && typeof v !== 'string') || String(v).trim() === '')
      || ![servicio, precalentamiento].every(horas => Number.isFinite(horas) && horas >= 0)
      || !Number.isInteger(turnos) || turnos < 1 || turnos > 3) throw new Error('Se encontraron datos de horas incompletos o inválidos.')
    lecturas.set(id, { servicio, precalentamiento, turnos })
  }

  const filas = dias.map(dia => {
    const equipos = calderasConHoras.map(c => lecturas.get(`${dia}:${c.id}`))
    return {
      fecha: new Date(dia + 'T00:00:00Z'),
      servicio: equipos.map(e => e?.servicio ?? null),
      precalentamiento: equipos.map(e => e?.precalentamiento ?? null),
      parcial: equipos.some(e => e !== undefined) && equipos.some(e => e?.turnos !== 3),
    }
  })
  const acumular = (valores: (number | null)[]) => {
    const registrados = valores.filter((valor): valor is number => valor !== null)
    return registrados.length ? registrados.reduce((a, b) => a + b, 0) : null
  }
  const servicio = calderasConHoras.map((_, i) => acumular(filas.map(f => f.servicio[i])))
  const precalentamiento = calderasConHoras.map((_, i) => acumular(filas.map(f => f.precalentamiento[i])))
  const equivalentes = precalentamiento.map(horas => horas === null ? null : horas / 12)
  const porCaldera = servicio.map((horas, i) => acumular([horas, equivalentes[i]]))
  return { filas, servicio, precalentamiento, equivalentes, porCaldera, total: acumular(porCaldera) }
}

export type ResumenHorasCalderasMes = ReturnType<typeof resumenHorasCalderasMes>

export function crearXlsxHorasCalderas(mes: string, respuesta: unknown): Uint8Array {
  return escribirXlsxHorasCalderas(resumenHorasCalderasMes(mes, respuesta))
}
