import { headers } from 'next/headers'
import { buildCheckoutUrl } from '@/lib/gateway'
import { createAdminClient } from '@/lib/supabase/admin'

// Cobros. SOLO servidor: el monto sale siempre de la base o de la configuración
// de precios, nunca del navegador, y el webhook lo compara con lo pagado.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function esUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID.test(valor)
}

async function siteOrigin(): Promise<string> {
  try {
    const h = await headers()
    const host = h.get('x-forwarded-host') || h.get('host')
    const proto = h.get('x-forwarded-proto') || 'https'
    if (host) return `${proto}://${host}`
  } catch { /* noop */ }
  return 'https://colombiapositiva.com'
}

// URL de pago de una pauta, por el precio guardado al crearla. null si no se
// puede cobrar (no existe, ya está pagada o la pasarela no está configurada).
export async function urlDePagoPauta(adId: unknown, email?: string): Promise<string | null> {
  if (!esUuid(adId)) return null
  const { data: pauta, error } = await createAdminClient()
    .from('ad_submissions')
    .select('price, paid')
    .eq('id', adId)
    .maybeSingle()
  if (error) console.error('[pagos] leer pauta:', error.message)
  if (!pauta || pauta.paid || !(Number(pauta.price) > 0)) return null

  return buildCheckoutUrl({
    reference: `pauta_${adId}`,
    amountCop: Number(pauta.price),
    redirectUrl: `${await siteOrigin()}/pauta?estado=recibido`,
    customerEmail: email,
  })
}

// URL de pago de una suscripción. El precio va en la referencia (firmada) para
// que un cambio de precios en el panel no afecte a quien ya estaba pagando.
export async function urlDePagoSuscripcion(subId: string, precioCop: number, email?: string): Promise<string | null> {
  return buildCheckoutUrl({
    reference: `sub_${subId}_${precioCop}`,
    amountCop: precioCop,
    redirectUrl: `${await siteOrigin()}/suscripcion?estado=recibido`,
    customerEmail: email,
  })
}

// Separa "sub_<id>_<precio>". Las referencias anteriores no traen el precio.
export function leerReferenciaSuscripcion(referencia: string): { id: string; precioCop: number | null } | null {
  const [, id, precio] = /^sub_([^_]+)(?:_(\d+))?$/.exec(referencia) ?? []
  if (!esUuid(id)) return null
  return { id, precioCop: precio ? Number(precio) : null }
}

export function pagoCubre(tx: { amount_in_cents?: unknown; currency?: unknown }, precioCop: number): boolean {
  const centavos = Number(tx.amount_in_cents)
  return tx.currency === 'COP' && precioCop > 0 && Number.isFinite(centavos) && centavos >= Math.round(precioCop * 100)
}
