import { esCalderaConHoras } from './tiposBitacoraCalderas.ts'
import type { BorradorBitacoraCalderas, EquipoCalderas, EstadoCalderas, HorasCaldera } from './tiposBitacoraCalderas'
import type { TipoTurno } from './tiposTurno'

export const duracionTurnoCalderas: Record<TipoTurno, number> = { dia: 8, tarde: 6, noche: 10 }

export const estadoConHoras = (estado: EstadoCalderas) => estado === 'Servicio' || estado === 'Precalentamiento'
export const estadoConOpcionHoras = (estado: EstadoCalderas) => estado === 'Mantenimiento' || estado === 'Reserva'
export const tieneHorasCaldera = (horas?: HorasCaldera) => !!horas && (horas.servicio !== '' || horas.precalentamiento !== '')

export function prepararHorasCaldera(
  equipo: EquipoCalderas, nombre: string, borrador: BorradorBitacoraCalderas,
  original?: BorradorBitacoraCalderas, turno?: TipoTurno,
) {
  if (!esCalderaConHoras(equipo)) return {}
  const horas = borrador.horasCalderas[equipo]
  const estado = borrador.equipos[equipo].estado
  const anteriores = original?.horasCalderas?.[equipo]
  const capturaObligatoria = !original || tieneHorasCaldera(anteriores)
  if (estadoConOpcionHoras(estado) && !horas.registrar) {
    return capturaObligatoria ? { horasServicio: '0', horasPrecalentamiento: '0' } : {}
  }
  if (!estadoConHoras(estado) && !estadoConOpcionHoras(estado)) return {}
  if (!capturaObligatoria && estado !== 'Precalentamiento' && !horas.registrar && !tieneHorasCaldera(horas)) return {}
  const maximo = turno ? duracionTurnoCalderas[turno] : 10
  const { servicio, precalentamiento } = horas
  if (!servicio.trim() || !precalentamiento.trim()) throw new Error(`Captura ambas cantidades de ${nombre}. Usa 0 si no aplica.`)
  const [enServicio, enPrecalentamiento] = [Number(servicio), Number(precalentamiento)]
  if (![enServicio, enPrecalentamiento].every(h => Number.isFinite(h) && h >= 0)
    || enServicio + enPrecalentamiento > maximo + Number.EPSILON * maximo) {
    throw new Error(`Las horas de ${nombre} deben ser positivas o cero y sumar hasta ${maximo} h.`)
  }
  return { horasServicio: servicio.trim(), horasPrecalentamiento: precalentamiento.trim() }
}
