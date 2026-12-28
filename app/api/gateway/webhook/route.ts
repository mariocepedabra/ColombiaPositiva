import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { verifyEventSignature } from '@/lib/gateway'
import { esUuid, leerReferenciaSuscripcion, pagoCubre } from '@/lib/pagos'
import { getPricing } from '@/lib/pricing'
import { getPlanFromPricing } from '@/lib/subscription'

// Webhook de la pasarela (Wompi). Recibe eventos de transacción, verifica la
// firma de eventos y, ante un pago APROBADO que cubra el precio, marca la pauta
// como pagada o activa la suscripción correspondiente.

// Aviso auténtico que no activa nada: se responde 200 para que no se repita.
function ignorar(motivo: string, referencia: string) {
  console.error(`[gateway/webhook] ${motivo}:`, referencia)
  return NextResponse.json({ received: true })
}

// Falla nuestra: con un 500 la pasarela vuelve a enviar el aviso más tarde.
function reintentar(paso: string, detalle: string) {
  console.error(`[gateway/webhook] ${paso}:`, detalle)
  return NextResponse.json({ error: 'Error interno' }, { status: 500 })
}

export async function POST(request: NextRequest) {
  try {
    const payload = await request.json()

    const valid = await verifyEventSignature(payload)
    if (!valid) {
      console.error('[gateway/webhook] firma inválida')
      return NextResponse.json({ error: 'Firma inválida' }, { status: 401 })
    }

    const tx = payload?.data?.transaction as
      | { status?: string; reference?: string; amount_in_cents?: number; currency?: string }
      | undefined
    if (!tx) return NextResponse.json({ received: true })

    // Solo nos interesan los pagos aprobados
    if (tx.status !== 'APPROVED') return NextResponse.json({ received: true })

    const reference = tx.reference || ''
    const admin = createAdminClient()

    if (reference.startsWith('pauta_')) {
      const adId = reference.slice('pauta_'.length)
      if (!esUuid(adId)) return ignorar('referencia de pauta inválida', reference)
      const { data: ad, error: readErr } = await admin
        .from('ad_submissions')
        .select('price, paid')
        .eq('id', adId)
        .maybeSingle()
      if (readErr) return reintentar('leer pauta', readErr.message)
      if (!ad) return ignorar('pauta inexistente', reference)
      if (ad.paid) return NextResponse.json({ received: true })
      if (!pagoCubre(tx, Number(ad.price))) return ignorar('el pago no cubre el precio de la pauta', reference)

      const { error } = await admin
        .from('ad_submissions')
        .update({ paid: true, payment_reference: reference })
        .eq('id', adId)
      if (error) return reintentar('marcar pauta', error.message)
    } else if (reference.startsWith('sub_')) {
      const ref = leerReferenciaSuscripcion(reference)
      if (!ref) return ignorar('referencia de suscripción inválida', reference)
      const { data: sub, error: readErr } = await admin
        .from('subscriptions')
        .select('plan, status')
        .eq('id', ref.id)
        .maybeSingle()
      if (readErr) return reintentar('leer suscripción', readErr.message)
      if (!sub) return ignorar('suscripción inexistente', reference)
      // Un aviso repetido no reinicia las fechas de una suscripción ya activada
      if (sub.status !== 'pendiente_pago') return ignorar('la suscripción no espera pago', reference)

      const plan = getPlanFromPricing(await getPricing(), sub.plan)
      if (!plan) return ignorar('plan desconocido', reference)
      if (!pagoCubre(tx, ref.precioCop ?? plan.priceCop)) return ignorar('el pago no cubre el precio del plan', reference)

      const start = new Date()
      const end = plan.durationDays
        ? new Date(start.getTime() + plan.durationDays * 24 * 60 * 60 * 1000)
        : null

      const { error } = await admin
        .from('subscriptions')
        .update({
          status: 'activa',
          start_date: start.toISOString(),
          end_date: end ? end.toISOString() : null,
          payment_reference: reference,
        })
        .eq('id', ref.id)
        .eq('status', 'pendiente_pago')
      if (error) return reintentar('activar suscripción', error.message)
    }

    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('[gateway/webhook] error:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
