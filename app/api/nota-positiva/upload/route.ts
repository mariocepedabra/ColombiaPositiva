import { NextRequest, NextResponse } from 'next/server'
import { crearFreno, extensionDeTipo, MENSAJE_FRENO } from '@/lib/formularios-publicos'
import { createAdminClient } from '@/lib/supabase/admin'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const MAX_SIZE = 5 * 1024 * 1024

const frenado = crearFreno(15)

export async function POST(request: NextRequest) {
  try {
    if (frenado(request)) {
      return NextResponse.json({ error: MENSAJE_FRENO }, { status: 429 })
    }
    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'No se recibió ningún archivo' }, { status: 400 })
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: 'Tipo de archivo no permitido. Usa JPG, PNG o WEBP.' }, { status: 400 })
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: 'La imagen no puede superar 5 MB' }, { status: 400 })
    }

    const supabase = createAdminClient()
    const filename = `nota-positiva/${Date.now()}-${Math.random().toString(36).slice(2)}.${extensionDeTipo(file.type)}`

    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    const { data, error } = await supabase.storage
      .from('article-images')
      .upload(filename, buffer, {
        contentType: file.type,
        cacheControl: '3600',
        upsert: false,
      })

    if (error) {
      console.error('Storage error:', error)
      return NextResponse.json({ error: 'Error al subir la imagen: ' + error.message }, { status: 500 })
    }

    const { data: urlData } = supabase.storage
      .from('article-images')
      .getPublicUrl(data.path)

    return NextResponse.json({ url: urlData.publicUrl })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
