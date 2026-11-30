import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import { createServer } from 'vite'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const contexto = { cuenta: id(2), area: 'calderas', turnoId: id(20) }
let server, cacheDir, servicio, auth, peticiones, responder

before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'copamex-autoguardado-'))
  globalThis.__borradoresRpc = {
    rpc(nombre, argumentos) {
      return { abortSignal: async signal => {
        signal.throwIfAborted()
        peticiones.push({ nombre, argumentos })
        return responder(nombre, argumentos)
      } }
    },
  }
  server = await createServer({
    configFile: false, envDir: false, cacheDir, server: { middlewareMode: true, hmr: false },
    plugins: [{
      name: 'borradores-de-prueba',
      enforce: 'pre',
      resolveId(fuente) { if (fuente === './supabase') return '\0borradores-rpc' },
      load(fuente) { if (fuente === '\0borradores-rpc') return 'export const supabase = globalThis.__borradoresRpc' },
    }],
  })
  servicio = await server.ssrLoadModule('/src/lib/borradoresReporteServidor.ts')
  auth = (await server.ssrLoadModule('/src/stores/authStore.ts')).useAuthStore
})
after(async () => {
  await server?.close()
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true })
  delete globalThis.__borradoresRpc
})

function iniciar() {
  servicio.retirarBorradorReporte(contexto)
  auth.setState({ estado: 'autenticado', perfil: { id: contexto.cuenta, rol: contexto.area, activo: true },
    sesion: { user: { id: contexto.cuenta } } })
  peticiones = []
  responder = nombre => ({ data: nombre === 'consultar_borrador_reporte_tecnico' ? null : true, error: null })
}

test('envía solo el último cambio antes del cierre y conserva los campos parciales y los ceros', async () => {
  iniciar()
  const estados = []
  servicio.programarBorradorReporte(contexto, { nivel: '1' }, () => ({ nivel: '1' }), estado => estados.push(estado))
  servicio.programarBorradorReporte(contexto, { nivel: '0', comentario: '' }, () => { throw new Error('Falta comentario') },
    estado => estados.push(estado))
  await servicio.sincronizarAntesDeCerrarTurno(contexto)
  assert.equal(peticiones.length, 2)
  assert.deepEqual(peticiones[1].argumentos.p_borrador, { nivel: '0', comentario: '' })
  assert.equal(peticiones[1].argumentos.p_datos_envio, null)
  assert.equal(estados.at(-1), 'guardado')
})

test('repite la misma versión si se pierde la confirmación y después sincroniza el cambio nuevo', async () => {
  iniciar()
  const estados = []
  await servicio.cargarBorradorReporte(contexto, new AbortController().signal)
  responder = () => { throw new Error('Conexión interrumpida') }
  servicio.programarBorradorReporte(contexto, { nivel: '2' }, () => ({ nivel: '2' }), estado => estados.push(estado))
  await servicio.sincronizarAntesDeCerrarTurno(contexto)
  const primero = peticiones.at(-1).argumentos
  assert.equal(estados.at(-1), 'error')
  responder = () => ({ data: true, error: null })
  servicio.programarBorradorReporte(contexto, { nivel: '3' }, () => ({ nivel: '3' }), estado => estados.push(estado))
  await servicio.sincronizarAntesDeCerrarTurno(contexto)
  assert.deepEqual(peticiones.at(-2).argumentos, primero)
  assert.equal(peticiones.at(-1).argumentos.p_version_anterior, primero.p_version)
  assert.deepEqual(peticiones.at(-1).argumentos.p_datos_envio, { nivel: '3' })
  assert.equal(estados.at(-1), 'guardado')
})

test('un conflicto de otra sesión no sobrescribe la versión del servidor', async () => {
  iniciar()
  const estados = []
  responder = nombre => nombre === 'consultar_borrador_reporte_tecnico'
    ? { data: { version: id(33), borrador: { nivel: '0' } }, error: null }
    : { error: { code: '40001' } }
  assert.deepEqual(await servicio.cargarBorradorReporte(contexto, new AbortController().signal), { version: id(33), borrador: { nivel: '0' } })
  servicio.programarBorradorReporte(contexto, { nivel: '9' }, () => null, estado => estados.push(estado))
  await servicio.sincronizarAntesDeCerrarTurno(contexto)
  await servicio.sincronizarAntesDeCerrarTurno(contexto)
  assert.equal(peticiones.length, 2)
  assert.equal(peticiones[1].argumentos.p_version_anterior, id(33))
  assert.equal(estados.at(-1), 'conflicto')
})

test('cerrar sesión cancela los cambios pendientes de esa cuenta', async () => {
  iniciar()
  servicio.programarBorradorReporte(contexto, { nivel: '0' }, () => ({ nivel: '0' }), () => {})
  auth.setState({ estado: 'sin-sesion', perfil: null, sesion: null })
  await servicio.sincronizarAntesDeCerrarTurno(contexto)
  assert.deepEqual(peticiones, [])
})
