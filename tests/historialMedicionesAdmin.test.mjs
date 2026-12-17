import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

const cuenta = 'admin-prueba'
let server, consultar, auth, simulado

before(async () => {
  server = await createServer({
    configFile: false, envDir: false, cacheDir: '.tmp/vite-tests/historial-mediciones-admin',
    server: { middlewareMode: true, hmr: false },
    plugins: [{
      name: 'supabase-simulado', enforce: 'pre',
      resolveId(id) {
        if (id === './supabase') return '\0supabase-uf'
      },
      load(id) {
        if (id === '\0supabase-uf') return 'export const supabase = {}'
      },
    }],
  })
  ;({ consultarHistorialMedicionesAdmin: consultar } = await server.ssrLoadModule('/src/lib/historialMedicionesAdmin.ts'))
  ;({ useAuthStore: auth } = await server.ssrLoadModule('/src/stores/authStore.ts'))
  ;({ supabase: simulado } = await server.ssrLoadModule('\0supabase-uf'))
})

after(async () => { await server?.close() })

function sesion(rol = 'admin') {
  auth.setState({ estado: 'autenticado', perfil: { id: cuenta, rol, activo: true }, sesion: { user: { id: cuenta } } })
}

function fila(id, fecha_operativa, consumo1 = 1050, consumo2 = 926, rechazo = 124) {
  return { id: String(id), fecha_operativa, consumo1, consumo2, rechazo, inicial1: 1748833, final1: 1749883 }
}

test('exporta todo el mes, reúne capturas del mismo día y omite las lecturas de medidor', async () => {
  sesion()
  const historial = [
    ...Array.from({ length: 49 }, (_, i) => fila(i, '2027-01-01')),
    fila(49, '2026-12-06'), fila(50, '2026-12-06', 50, 44, 6),
    fila(51, '2026-12-01', 0, 0, 0), fila(52, '2026-11-30'),
  ]
  const offsets = []
  simulado.rpc = (nombre, filtros) => {
    assert.equal(nombre, 'consultar_historial_mediciones_admin')
    assert.equal(filtros.p_modulo, 'uf')
    offsets.push(filtros.p_offset)
    const fin = filtros.p_offset + filtros.p_limite
    return { abortSignal: async () => ({ data: { filas: historial.slice(filtros.p_offset, fin), mas: fin < historial.length } }) }
  }
  assert.deepEqual(await consultar(cuenta, 'uf', '2026-12', 'dia', new AbortController().signal), [
    { periodo: '2026-12-01', consumo1: 0, consumo2: 0, rechazo: 0 },
    { periodo: '2026-12-06', consumo1: 1100, consumo2: 970, rechazo: 130 },
  ])
  assert.deepEqual(offsets, [0, 49])
  assert.deepEqual(await consultar(cuenta, 'uf', '2027-02', 'dia', new AbortController().signal), [])
})

test('Pozos agrupa por día del mes elegido o por mes de todo el año', async () => {
  sesion()
  const filas = [
    { id: '5', fecha_operativa: '2027-01-01', consumo1: 9, consumo2: 9 },
    { id: '4', fecha_operativa: '2026-12-07', consumo1: 0, consumo2: 944 },
    { id: '3', fecha_operativa: '2026-12-07', consumo1: 40, consumo2: 20 },
    { id: '2', fecha_operativa: '2026-12-01', consumo1: 359, consumo2: 291 },
    { id: '1', fecha_operativa: '2026-01-31', consumo1: 10, consumo2: 20 },
    { id: '0', fecha_operativa: '2025-12-31', consumo1: 8, consumo2: 8 },
  ]
  simulado.rpc = (_, filtros) => {
    assert.equal(filtros.p_modulo, 'pozos')
    return { abortSignal: async () => ({ data: { filas, mas: false } }) }
  }
  const signal = new AbortController().signal
  assert.deepEqual(await consultar(cuenta, 'pozos', '2026-12', 'dia', signal), [
    { periodo: '2026-12-01', consumo1: 359, consumo2: 291, rechazo: 0 },
    { periodo: '2026-12-07', consumo1: 40, consumo2: 964, rechazo: 0 },
  ])
  assert.deepEqual(await consultar(cuenta, 'pozos', '2026-01', 'mes', signal), [
    { periodo: '2026-01', consumo1: 10, consumo2: 20, rechazo: 0 },
    { periodo: '2026-12', consumo1: 399, consumo2: 1255, rechazo: 0 },
  ])
})

test('rechaza una sesión sin permiso y una página que cambió durante la consulta', async () => {
  const signal = new AbortController().signal
  sesion('calderas')
  simulado.rpc = () => assert.fail('La cuenta sin permiso no debe consultar el historial.')
  await assert.rejects(consultar(cuenta, 'pozos', '2026-12', 'mes', signal), /permiso|administraci/i)
  sesion()
  simulado.rpc = (_, filtros) => ({ abortSignal: async () => ({ data: filtros.p_offset === 0
    ? { filas: Array.from({ length: 50 }, (_, i) => fila(i, '2027-01-01')), mas: true }
    : { filas: [fila(99, '2026-12-06')], mas: false } }) })
  await assert.rejects(consultar(cuenta, 'uf', '2026-12', 'dia', signal), /historial cambió/)
})
