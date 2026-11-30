const maxArchivo = 20 * 1024 * 1024
const maxXml = 8 * 1024 * 1024
const firmaFinal = 0x06054b50
const firmaCentral = 0x02014b50
const firmaLocal = 0x04034b50

interface Entrada { nombre: string; offset: number; comprimido: number; longitud: number; metodo: number; crc: number }

function errorZip(): never { throw new Error('El archivo DOCX está dañado o usa un formato ZIP no compatible.') }

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export async function abrirPartesRelevantes(archivo: Blob) {
  if (archivo.size > maxArchivo) throw new Error('El DOCX supera el límite de 20 MB.')
  const buffer = await archivo.arrayBuffer()
  if (buffer.byteLength < 22) errorZip()
  const bytes = new Uint8Array(buffer), vista = new DataView(buffer)
  const decodificar = new TextDecoder('utf-8', { fatal: true })
  const u16 = (p: number) => vista.getUint16(p, true)
  const u32 = (p: number) => vista.getUint32(p, true)
  let final = buffer.byteLength - 22
  const minimo = Math.max(0, final - 65535)
  while (final >= minimo && (u32(final) !== firmaFinal || final + 22 + u16(final + 20) !== bytes.length)) final--
  if (final < minimo || u16(final + 4) || u16(final + 6)) errorZip()
  const total = u16(final + 10), inicioCentral = u32(final + 16)
  if (total === 0 || total > 2048 || u16(final + 8) !== total || inicioCentral + u32(final + 12) !== final) errorZip()

  const entradas = new Map<string, Entrada>()
  let p = inicioCentral
  for (let i = 0; i < total; i++) {
    if (p + 46 > final || u32(p) !== firmaCentral) errorZip()
    const flags = u16(p + 8), metodo = u16(p + 10)
    const n = u16(p + 28), e = u16(p + 30), comentario = u16(p + 32)
    const siguiente = p + 46 + n + e + comentario
    if ((flags & 0x2041) || !n || siguiente > final || u16(p + 34) !== 0) errorZip()
    const nombre = decodificar.decode(bytes.subarray(p + 46, p + 46 + n))
    if (entradas.has(nombre)) errorZip()
    if (/vbaProject|macroEnabled|EncryptedPackage/i.test(nombre)) throw new Error('Usa un DOCX sin macros ni cifrado.')
    entradas.set(nombre, { nombre, metodo, crc: u32(p + 16), comprimido: u32(p + 20), longitud: u32(p + 24), offset: u32(p + 42) })
    p = siguiente
  }
  if (p !== final) errorZip()

  async function leerXml(nombre: string) {
    const entrada = entradas.get(nombre)
    if (!entrada) errorZip()
    const { offset, longitud, comprimido, metodo, crc } = entrada
    if (longitud > maxXml) throw new Error('Una parte del documento supera el tamaño admitido.')
    if (offset + 30 > inicioCentral || u32(offset) !== firmaLocal || u16(offset + 8) !== metodo || (u16(offset + 6) & 0x2041)) errorZip()
    const finNombre = offset + 30 + u16(offset + 26)
    const inicio = finNombre + u16(offset + 28)
    if (inicio + comprimido > inicioCentral || decodificar.decode(bytes.subarray(offset + 30, finNombre)) !== nombre) errorZip()
    let contenido: Uint8Array
    if (metodo === 0) {
      if (comprimido !== longitud) errorZip()
      contenido = bytes.subarray(inicio, inicio + comprimido)
    } else if (metodo === 8) {
      let descompresor: DecompressionStream
      try { descompresor = new DecompressionStream('deflate-raw') }
      catch { throw new Error('Este navegador no puede abrir DOCX comprimidos. Usa una versión actual de Edge o Chrome.') }
      const flujo = archivo.slice(inicio, inicio + comprimido).stream().pipeThrough(descompresor).getReader()
      contenido = new Uint8Array(longitud)
      let escrito = 0
      try {
        for (;;) {
          const { value, done } = await flujo.read()
          if (done) break
          if (escrito + value.length > longitud) errorZip()
          contenido.set(value, escrito)
          escrito += value.length
        }
        if (escrito !== longitud) errorZip()
      } finally { await flujo.cancel().catch(() => undefined) }
    } else return errorZip()
    if (crc32(contenido) !== crc) errorZip()
    const xml = decodificar.decode(contenido)
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('El documento contiene XML no permitido.')
    return xml
  }

  return { leerXml }
}
