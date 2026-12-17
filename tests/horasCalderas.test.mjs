import assert from 'node:assert/strict'
import test from 'node:test'
import { borradorBitacoraCalderas } from '../src/lib/tiposBitacoraCalderas.ts'
import { prepararHorasCaldera } from '../src/lib/horasCalderas.ts'
import { crearXlsxHorasCalderas, fechasMesCalderas, resumenHorasCalderasMes } from '../src/lib/horasCalderasMensual.ts'

test('horas separadas en ambos estados y al cerrar en mantenimiento', () => {
  const borrador = borradorBitacoraCalderas()
  const equipo = 'caldera_2'
  const preparar = (original, turno = 'dia') => prepararHorasCaldera(equipo, 'Caldera 2', borrador, original, turno)
  borrador.equipos[equipo].estado = 'Servicio'
  assert.throws(() => preparar(), /ambas cantidades/)
  borrador.horasCalderas[equipo] = { servicio: '6', precalentamiento: '2', registrar: false }
  assert.deepEqual(preparar(), { horasServicio: '6', horasPrecalentamiento: '2' })
  assert.throws(() => preparar(undefined, 'tarde'), /hasta 6 h/)
  borrador.equipos[equipo].estado = 'Precalentamiento'
  assert.deepEqual(preparar(), { horasServicio: '6', horasPrecalentamiento: '2' })
  borrador.equipos[equipo].estado = 'Mantenimiento'
  assert.deepEqual(preparar(), { horasServicio: '0', horasPrecalentamiento: '0' })
  borrador.horasCalderas[equipo].registrar = true
  assert.deepEqual(preparar(), { horasServicio: '6', horasPrecalentamiento: '2' })
  assert.deepEqual(prepararHorasCaldera('sulzer_469', 'Sulzer 469', borrador), {})
})

test('corregir un histórico sin horas conserva datos ausentes y permite capturar un valor explícito', () => {
  const original = borradorBitacoraCalderas()
  original.equipos.caldera_2.estado = 'Mantenimiento'
  const correccion = structuredClone(original)
  assert.deepEqual(prepararHorasCaldera('caldera_2', 'Caldera 2', correccion, original), {})
  correccion.horasCalderas.caldera_2 = { servicio: '0', precalentamiento: '0', registrar: true }
  assert.deepEqual(prepararHorasCaldera('caldera_2', 'Caldera 2', correccion, original), { horasServicio: '0', horasPrecalentamiento: '0' })
})

test('una fila por día, ceros explícitos, días incompletos y conversión fraccionaria del mes', () => {
  const mes = '2028-02'
  const filas = [
    { fecha_operativa: '2028-02-01', equipo: 'caldera_2', servicio: '7', precalentamiento: '12', turnos_capturados: 3 },
    { fecha_operativa: '2028-02-02', equipo: 'caldera_2', servicio: 1, precalentamiento: 6, turnos_capturados: 2 },
    { fecha_operativa: '2028-02-02', equipo: 'caldera_3', servicio: 0, precalentamiento: 0, turnos_capturados: 2 },
  ]
  const hoja = resumenHorasCalderasMes(mes, filas)
  assert.equal(fechasMesCalderas(mes).length, 29)
  assert.equal(hoja.filas.length, 29)
  assert.deepEqual(hoja.filas[0].servicio, [7, null, null, null])
  assert.deepEqual(hoja.filas[1].precalentamiento, [6, 0, null, null])
  assert.equal(hoja.filas[1].parcial, true)
  assert.equal(hoja.filas[2].servicio[0], null)
  assert.equal(hoja.filas[2].parcial, false)
  assert.deepEqual(hoja.porCaldera, [9.5, 0, null, null])
  assert.equal(hoja.total, 9.5)
  assert.throws(() => resumenHorasCalderasMes(mes, [...filas, filas[0]]), /inválidos/)
  const paquete = crearXlsxHorasCalderas(mes, filas)
  const contenido = new TextDecoder().decode(paquete)
  assert.match(contenido, /mergeCell ref="A1:E1"/)
  assert.match(contenido, /mergeCell ref="J1:N1"/)
  assert.match(contenido, /r="A4" s="5">/)
  assert.match(contenido, /r="L4" s="1"><v>0<\/v>/)
  assert.match(contenido, /r="B5" s="1"><\/c>/)
  assert.match(contenido, /r="K33" s="4"><f>[^<]*\/12\)<\/f><v>1\.5<\/v>/)
  assert.match(contenido, /r="B35" s="7"><f>[^<]+<\/f><v>9\.5<\/v>/)
  assert.match(contenido, /TOTAL FINAL/)
  assert.doesNotMatch(contenido, /autoFilter|<pane\b/)
})

test('el Excel muestra los totales de precalentamiento y conserva los días sin captura', () => {
  const paquete = crearXlsxHorasCalderas('2026-12', [
    { fecha_operativa: '2026-12-01', equipo: 'caldera_6', servicio: 0, precalentamiento: 20, turnos_capturados: 3 },
    { fecha_operativa: '2026-12-02', equipo: 'caldera_6', servicio: 0, precalentamiento: 15.25, turnos_capturados: 3 },
  ])
  const contenido = new TextDecoder().decode(paquete)
  assert.ok(contenido.includes('<c r="N34" s="4"><f>SUM(N3:N33)</f><v>35.25</v></c>'))
  assert.ok(contenido.includes('<c r="K34" s="4"><f>SUM(K3:K33)</f><v>0</v></c>'))
  assert.ok(contenido.includes('<c r="N35" s="4"><f>IF(COUNT(N3:N33)=0,"",SUM(N3:N33)/12)</f><v>2.9375</v></c>'))
  assert.ok(contenido.includes('<c r="K35" s="4" t="str"><f>IF(COUNT(K3:K33)=0,"",SUM(K3:K33)/12)</f><v></v></c>'))
  assert.ok(contenido.includes('<c r="N5" s="1"></c>'))
})
