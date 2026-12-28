import type { NextRequest } from 'next/server'

// Piezas comunes de los formularios que cualquiera puede enviar sin cuenta
// (pauta y Nota Positiva): freno por IP, textos seguros para correo y
// extensión de archivo según su tipo real.

// Freno sencillo por IP, por instancia. Quita las ráfagas de un script sin
// molestar a quien envía un formulario de verdad.
export function crearFreno(maximo: number, ventanaMs = 10 * 60_000) {
  const intentos = new Map<string, number[]>()
  return (request: NextRequest): boolean => {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'desconocida'
    const ahora = Date.now()
    const recientes = (intentos.get(ip) ?? []).filter((t) => ahora - t < ventanaMs)
    if (recientes.length >= maximo) return true
    recientes.push(ahora)
    if (intentos.size > 5000) intentos.clear()
    intentos.set(ip, recientes)
    return false
  }
}

export const MENSAJE_FRENO = 'Demasiados envíos seguidos. Espera unos minutos e inténtalo de nuevo.'

export function escaparHtml(valor: unknown): string {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Asunto de correo: una sola línea y sin alargarse.
export function textoDeAsunto(valor: unknown): string {
  return String(valor ?? '').replace(/[\r\n]+/g, ' ').slice(0, 150)
}

// Solo direcciones web normales; cualquier otra cosa (javascript:, data:…) es null.
export function enlaceWeb(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor.trim()) return null
  try {
    const url = new URL(valor.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? valor.trim() : null
  } catch {
    return null
  }
}

const EXTENSIONES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}

// La extensión sale del tipo ya validado, nunca del nombre que manda el visitante.
export function extensionDeTipo(contentType: string): string {
  return EXTENSIONES[contentType] ?? 'bin'
}
