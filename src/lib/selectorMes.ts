import type { MouseEvent } from 'react'

export function abrirSelectorMes(evento: MouseEvent<HTMLInputElement>): void {
  const campo = evento.currentTarget
  if (!campo.showPicker) return

  try {
    campo.showPicker()
    evento.preventDefault()
  } catch {
    // Cuando el navegador restringe showPicker, conserva la acción nativa del campo.
  }
}
