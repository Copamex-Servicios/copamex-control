import type { ReportesIndividuales } from './reportesIndividuales'
// Borrador visual por turno. No representa una captura persistida ni una cola offline.
export const equiposCalderas = [
  { id: 'caldera_2', nombre: 'Caldera 2' }, { id: 'caldera_3', nombre: 'Caldera 3' },
  { id: 'caldera_5', nombre: 'Caldera 5' }, { id: 'caldera_6', nombre: 'Caldera 6' },
  { id: 'sulzer_436', nombre: 'Sulzer 435' }, { id: 'sulzer_469', nombre: 'Sulzer 469' },
  { id: 'sulzer_470', nombre: 'Sulzer 470' }, { id: 'sulzer_456', nombre: 'Sulzer 456' },
] as const
export type EquipoCalderas = typeof equiposCalderas[number]['id']
export const calderasConHoras = [equiposCalderas[0], equiposCalderas[1], equiposCalderas[2], equiposCalderas[3]] as const
export type CalderaConHoras = typeof calderasConHoras[number]['id']
export const esCalderaConHoras = (equipo: EquipoCalderas): equipo is CalderaConHoras =>
  calderasConHoras.some(caldera => caldera.id === equipo)
export const estadosEquipoCalderas = ['Servicio', 'Reserva', 'Mantenimiento'] as const
export const estadosCalderaConHoras = ['Servicio', 'Precalentamiento', 'Reserva', 'Mantenimiento'] as const
export type EstadoCalderas = '' | typeof estadosCalderaConHoras[number]
export interface HorasCaldera {
  servicio: string
  precalentamiento: string
  registrar: boolean
}
export type EstadoUFBitacora = '' | 'Servicio' | 'Alarmada (F/S)' | 'Lavado'
export type EstadoCompresor = '' | 'Servicio' | 'Preparado' | 'Mantenimiento'
export const pilasCalderas = [
  { id: 'pila_1_3', capturaBombaYPresion: false, nombre: 'Pila 1 y 3', unidadPresion: 'bar', bombas: ['740', '741'] },
  { id: 'pila_2', capturaBombaYPresion: false, nombre: 'Pila 2', unidadPresion: 'kg/cm²', bombas: ['185', '186', '187'] },
  { id: 'pila_calderas', capturaBombaYPresion: true, nombre: 'Pila Calderas', unidadPresion: 'kg/cm²', bombas: ['406', '405'] },
  { id: 'pila_4', capturaBombaYPresion: false, nombre: 'Pila 4', unidadPresion: 'kg/cm²', bombas: ['1034', '1035'] },
] as const
export type PilaCalderas = typeof pilasCalderas[number]['id']
export const equiposAguaCalderas = [
  { id: 'norte', nombre: 'Bomba Norte' }, { id: 'sur', nombre: 'Bomba Sur' },
  { id: 'pozo1', nombre: 'Pozo 1' }, { id: 'pozo2', nombre: 'Pozo 2' },
] as const
export type CampoCalderas = 'nivel_condensado' | 'presion_432' | 'presion_433' | 'presion_422' | 'presion_424'
  | 'flujo_osmosis' | 'dureza_total_ppm' | 'flujo_uf' | 'nivel_rotoplas' | 'presion_aire' | 'nivel_agua_potable'
export interface BorradorBitacoraCalderas {
  reporteRelevante: string
  reportesOperadores?: ReportesIndividuales
  equipos: Record<EquipoCalderas, { estado: EstadoCalderas; presion: string }>
  horasCalderas: Record<CalderaConHoras, HorasCaldera>
  mediciones: Record<CampoCalderas, string>
  pilas: Record<PilaCalderas, { nivel: string; bomba: string; presion: string }>
  compresores: Record<'1' | '2' | '3' | '4', EstadoCompresor>
  estadoUF: EstadoUFBitacora
  comentariosPilas: string
  comentariosCompresores: string
  comentariosUF: string
  servicioAgua: Record<typeof equiposAguaCalderas[number]['id'], boolean>
}
export function borradorBitacoraCalderas(): BorradorBitacoraCalderas {
  return {
    reporteRelevante: '',
    equipos: Object.fromEntries(equiposCalderas.map(e => [e.id, { estado: '', presion: '' }])) as BorradorBitacoraCalderas['equipos'],
    horasCalderas: Object.fromEntries(calderasConHoras.map(e => [e.id, { servicio: '', precalentamiento: '', registrar: false }])) as BorradorBitacoraCalderas['horasCalderas'],
    mediciones: { nivel_condensado: '', presion_432: '', presion_433: '', presion_422: '', presion_424: '',
      flujo_osmosis: '', dureza_total_ppm: '', flujo_uf: '', nivel_rotoplas: '', presion_aire: '', nivel_agua_potable: '' },
    pilas: Object.fromEntries(pilasCalderas.map(p => [p.id, { nivel: '', bomba: '', presion: '' }])) as BorradorBitacoraCalderas['pilas'],
    compresores: { '1': '', '2': '', '3': '', '4': '' }, estadoUF: '', comentariosUF: '', comentariosPilas: '', comentariosCompresores: '',
    servicioAgua: { norte: false, sur: false, pozo1: false, pozo2: false },
  }
}
