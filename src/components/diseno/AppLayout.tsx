import { AvisosEntrada } from '../operativo/AvisosEntrada'
import { Suspense, useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Topbar } from './Topbar'
import type { AccesoVisual, SubmenuVisual } from './tipos'
import './sistemaVisual.css'
import './disenoActualizado.css'
import './inicioFondoSuave.css'
import './navegacionSuperior.css'
import './adaptacionResponsive.css'
import './temaAdministracion.css'

const claveTemaAdministracion = 'copamex:tema-administracion'

export function AppLayout({ accesos, nombre, rol, titulo, cerrando, alSalir, children, submenu, alAbrirBitacora, probarTemaAdministracion = false }: { accesos: readonly AccesoVisual[]; nombre: string; rol: string; titulo: string; cerrando: boolean; alSalir: () => void; children: ReactNode; submenu?: SubmenuVisual; alAbrirBitacora?: () => void; probarTemaAdministracion?: boolean }) {
  const id = useId()
  const [oscuro, setOscuro] = useState(() => {
    try { return window.localStorage.getItem(claveTemaAdministracion) === 'oscuro' }
    catch { return false }
  })
  const [transicionTema, setTransicionTema] = useState(false)
  useEffect(() => {
    if (!transicionTema) return
    const temporizador = window.setTimeout(() => setTransicionTema(false), 900)
    return () => window.clearTimeout(temporizador)
  }, [transicionTema])
  function cambiarTema(siguienteOscuro: boolean) {
    setTransicionTema(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    setOscuro(siguienteOscuro)
    try { window.localStorage.setItem(claveTemaAdministracion, siguienteOscuro ? 'oscuro' : 'claro') }
    catch { /* El selector sigue funcionando durante la sesión. */ }
  }
  return <div className="co-layout co-layout-horizontal" data-tema-administracion={probarTemaAdministracion && oscuro ? 'oscuro' : undefined} data-transicion-tema={probarTemaAdministracion && transicionTema || undefined}>
    <a className="co-skip" href={`#${id}`}>Ir al contenido</a>
    <Topbar accesos={accesos} submenu={submenu} nombre={nombre} rol={rol} cerrando={cerrando} alSalir={alSalir} alAbrirBitacora={alAbrirBitacora}
      temaAdministracion={probarTemaAdministracion ? { oscuro, cambiar: cambiarTema } : undefined} />
    <div className={titulo === 'Inicio' ? 'co-workspace co-workspace-inicio' : 'co-workspace'}><AvisosEntrada /><main id={id} tabIndex={-1} className="co-main"><Suspense fallback={<p className="co-module-loading" role="status">Cargando módulo…</p>}>{children}</Suspense></main></div>
  </div>
}
