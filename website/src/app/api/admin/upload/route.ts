import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { createAdminClient } from '@/lib/supabase'
import { requireEvenementen, requireGroepsleiding, requireLeiding, requireVerhuur, requireWebshop } from '@/lib/auth'

const MAX_BYTES = 10 * 1024 * 1024 // 10 MB
// Toegestane MIME-types → extensie. Extensie wordt afgeleid van het
// gevalideerde MIME-type, niet van file.name (dat is door de client te spoofen).
const ALLOWED_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
  // Presentaties (bijlage bij een activiteit).
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
}
// Omslagfoto's & productfoto's: enkel afbeeldingen.
const IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
])

/**
 * Optimaliseert een afbeelding met sharp:
 * - Draait de foto automatisch op basis van EXIF (smartphone stand)
 * - Herschaalt naar max 1920x1920px (behoud verhouding)
 * - Comprimeert naar WebP (kwaliteit 82) voor maximale besparing op bestandsgrootte
 */
async function optimizeImageBuffer(
  buffer: Buffer,
  mimeType: string
): Promise<{ buffer: Buffer; contentType: string; ext: string }> {
  if (!IMAGE_MIME.has(mimeType)) {
    return {
      buffer,
      contentType: mimeType,
      ext: ALLOWED_MIME[mimeType] || 'bin',
    }
  }

  try {
    const optimizedBuffer = await sharp(buffer)
      .rotate() // Automatische EXIF-oriëntatie correctie
      .resize({
        width: 1920,
        height: 1920,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer()

    return {
      buffer: optimizedBuffer,
      contentType: 'image/webp',
      ext: 'webp',
    }
  } catch (err) {
    console.error('Fout bij verwerken afbeelding met sharp, valt terug op origineel:', err)
    return {
      buffer,
      contentType: mimeType,
      ext: ALLOWED_MIME[mimeType] || 'jpg',
    }
  }
}

// 'agenda' = elke leiding of het account evenementen (banner/uitnodiging bij een activiteit).
// 'verhuur' = het account verhuur of groepsleiding (huishoudelijk reglement).
type UploadRole = 'leiding' | 'groepsleiding' | 'webshop' | 'agenda' | 'verhuur'

interface UploadRule {
  role: UploadRole
  bucket: 'kamp-fotos' | 'kamp-bestanden'
  imageOnly: boolean
  filename: (ext: string, formData: FormData) => string
}

// Elk uploadtype met de minimaal vereiste rol. Prefixen moeten overeenkomen met
// OWNED_PREFIXES in lib/storage-cleanup.ts (anders wordt een vervangen foto nooit opgeruimd).
function uploadRuleFor(uploadType: string): UploadRule | null {
  const now = Date.now()
  // Activiteiten in de agenda: elke leiding, en het account evenementen.
  if (uploadType === 'evenement-banner') {
    return { role: 'agenda', bucket: 'kamp-fotos', imageOnly: true, filename: ext => `ev-banner-${now}.${ext}` }
  }
  if (uploadType === 'evenement-document') {
    return { role: 'agenda', bucket: 'kamp-bestanden', imageOnly: false, filename: ext => `ev-doc-${now}.${ext}` }
  }
  // Productfoto's: webshop + groepsleiding.
  if (uploadType === 'shop-product-foto') {
    return {
      role: 'webshop',
      bucket: 'kamp-fotos',
      imageOnly: true,
      filename: (ext, formData) => {
        const rawId = String(formData.get('productId') ?? '')
        const productId = rawId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'item'
        return `shop-product-${productId}-${now}.${ext}`
      },
    }
  }
  // Leidingbeheer (tak-/groepsleidingfoto's): groepsleiding.
  if (uploadType === 'tak-leiding-foto' || /^tak-foto-[a-z]+$/.test(uploadType)) {
    return { role: 'groepsleiding', bucket: 'kamp-fotos', imageOnly: true, filename: ext => `tak-leiding-${now}.${ext}` }
  }
  // Portaalinstellingen: groepsleiding.
  if (uploadType === 'home-leiding-foto' || uploadType === 'portal-login-foto') {
    return { role: 'groepsleiding', bucket: 'kamp-fotos', imageOnly: true, filename: ext => `${uploadType}-${now}.${ext}` }
  }
  // Verhuur: huishoudelijk reglement (PDF), verhuur + groepsleiding.
  if (uploadType === 'verhuur-reglement') {
    return { role: 'verhuur', bucket: 'kamp-bestanden', imageOnly: false, filename: ext => `verhuur-reglement-${now}.${ext}` }
  }
  // Live bewerken van de publieke site: groepsleiding.
  if (['site-content', 'home-hero-foto', 'verhuur', 'tak-banner', 'general-photo'].includes(uploadType)) {
    return { role: 'groepsleiding', bucket: 'kamp-fotos', imageOnly: true, filename: ext => `site-${uploadType}-${now}.${ext}` }
  }
  return null
}

async function hasRole(role: UploadRole) {
  if (role === 'groepsleiding') return Boolean(await requireGroepsleiding())
  if (role === 'webshop') return Boolean(await requireWebshop())
  if (role === 'agenda') return Boolean((await requireLeiding()) || (await requireEvenementen()))
  if (role === 'verhuur') return Boolean(await requireVerhuur())
  return Boolean(await requireLeiding())
}

// Uploadt een nieuw bestand en geeft de publieke URL terug. Oude bestanden worden
// hier bewust NIET verwijderd: dat gebeurt pas na het opslaan van de nieuwe waarde
// (zie removeReplacedFiles in lib/storage-cleanup.ts). Een eventuele 'oldUrl' in
// het formulier wordt genegeerd.
export async function POST(req: NextRequest) {
  try {
    const user = (await requireLeiding()) || (await requireEvenementen()) || (await requireVerhuur())
    if (!user) {
      return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })
    }

    const formData = await req.formData()
    const file = formData.get('file')
    const uploadType = formData.get('type')

    if (!(file instanceof File) || typeof uploadType !== 'string' || !uploadType) {
      return NextResponse.json({ error: 'Bestand en type zijn verplicht' }, { status: 400 })
    }

    const rule = uploadRuleFor(uploadType)
    if (!rule) {
      return NextResponse.json({ error: 'Ongeldig uploadtype' }, { status: 400 })
    }
    if (!(await hasRole(rule.role))) {
      return NextResponse.json({ error: 'Geen toegang voor dit soort upload' }, { status: 403 })
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Bestand is te groot (max. 10 MB).' }, { status: 400 })
    }

    let effectiveMime = file.type
    if (!effectiveMime || !ALLOWED_MIME[effectiveMime]) {
      const extMatch = file.name.split('.').pop()?.toLowerCase()
      if (extMatch === 'jpg' || extMatch === 'jpeg') effectiveMime = 'image/jpeg'
      else if (extMatch === 'png') effectiveMime = 'image/png'
      else if (extMatch === 'webp') effectiveMime = 'image/webp'
      else if (extMatch === 'pdf') effectiveMime = 'application/pdf'
      else if (extMatch === 'gif') effectiveMime = 'image/gif'
      else if (extMatch === 'heic') effectiveMime = 'image/heic'
      else if (extMatch === 'heif') effectiveMime = 'image/heif'
      else if (extMatch === 'avif') effectiveMime = 'image/avif'
      else if (extMatch === 'pptx') effectiveMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    }

    const initialExt = ALLOWED_MIME[effectiveMime]
    if (!initialExt) {
      return NextResponse.json({ error: 'Bestandstype niet toegestaan. Enkel PDF, JPG, PNG of WebP.' }, { status: 400 })
    }
    if (rule.imageOnly && !IMAGE_MIME.has(effectiveMime)) {
      return NextResponse.json({ error: 'Foto moet een afbeelding zijn (JPG, PNG, WebP of HEIC).' }, { status: 400 })
    }

    const arrayBuffer = await file.arrayBuffer()
    const rawBuffer = Buffer.from(arrayBuffer)

    // Automatische compressie en herschaling via sharp indien het een foto betreft
    const { buffer, contentType, ext } = await optimizeImageBuffer(rawBuffer, effectiveMime)

    const admin = createAdminClient()
    const filename = rule.filename(ext, formData)

    const { error: storageError } = await admin.storage
      .from(rule.bucket)
      .upload(filename, buffer, { contentType, upsert: false })
    if (storageError) throw storageError

    const { data: pub } = admin.storage.from(rule.bucket).getPublicUrl(filename)
    return NextResponse.json({ url: pub.publicUrl, filename })
  } catch (err: unknown) {
    console.error('Upload API error:', err)
    const message = err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : 'Serverfout bij uploaden'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
