'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import { useEditMode } from '@/components/editing/EditContext'
import EditGalleryModal from '@/components/editing/EditGalleryModal'

// Fotocarrousel bovenaan /verhuur (zoals op Kampas): pijltjes, puntjes, vegen op gsm.
// De foto's komen uit site_content 'verhuur.gallery.photos' en zijn via Live bewerken
// te beheren (zelfde lijst als de vroegere fotogalerij).

const KEY = 'verhuur.gallery.photos'

export default function VerhuurCarousel({ photos: initialPhotos }: { photos: string[] }) {
  const { isEditMode, getContent, setDraftContent } = useEditMode()
  const [index, setIndex] = useState(0)
  const [touchStart, setTouchStart] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<string[] | null>(null)

  const galleryJson = getContent?.(KEY, 'content', '')
  const photos = useMemo(() => {
    if (saved) return saved
    if (galleryJson) {
      try {
        const parsed = JSON.parse(galleryJson)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed as string[]
      } catch {}
    }
    return initialPhotos
  }, [saved, galleryJson, initialPhotos])

  const count = photos.length
  const current = count > 0 ? index % count : 0
  const go = (i: number) => setIndex(((i % count) + count) % count)

  function onSaved(updated: string[]) {
    setSaved(updated)
    setIndex(0)
    setDraftContent?.(KEY, { page: 'verhuur', section: 'gallery', content: JSON.stringify(updated) })
  }

  return (
    <div className="vh-carousel">
      <div
        className="vh-carousel-frame"
        role="region"
        aria-roledescription="carrousel"
        aria-label="Foto's van het lokaal"
        tabIndex={0}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') go(current - 1)
          if (e.key === 'ArrowRight') go(current + 1)
        }}
        onTouchStart={e => setTouchStart(e.touches[0].clientX)}
        onTouchEnd={e => {
          if (touchStart === null) return
          const dx = e.changedTouches[0].clientX - touchStart
          if (dx > 40) go(current - 1)
          if (dx < -40) go(current + 1)
          setTouchStart(null)
        }}
      >
        {photos.map((src, i) => (
          <div key={src + i} className={`vh-carousel-slide${i === current ? ' is-active' : ''}`} aria-hidden={i !== current}>
            {/* Enkel de huidige en de volgende foto laden. */}
            {(i === current || i === (current + 1) % count) && (
              <Image
                src={src}
                alt={`Lokaal Scouts Kriko-M, foto ${i + 1} van ${count}`}
                fill
                sizes="(max-width: 960px) 100vw, 60vw"
                style={{ objectFit: 'cover' }}
              />
            )}
          </div>
        ))}

        {count > 1 && (
          <>
            <button type="button" className="vh-carousel-arrow is-prev" onClick={() => go(current - 1)} aria-label="Vorige foto">
              <i className="fa-solid fa-chevron-left" aria-hidden="true" />
            </button>
            <button type="button" className="vh-carousel-arrow is-next" onClick={() => go(current + 1)} aria-label="Volgende foto">
              <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </button>
            <div className="vh-carousel-dots">
              {photos.map((src, i) => (
                <button
                  key={src + i}
                  type="button"
                  className={`vh-carousel-dot${i === current ? ' is-active' : ''}`}
                  onClick={() => go(i)}
                  aria-label={`Foto ${i + 1}`}
                  aria-current={i === current}
                />
              ))}
            </div>
          </>
        )}

        {isEditMode && (
          <button type="button" className="vh-carousel-edit" onClick={() => setEditing(true)}>
            <i className="fa-solid fa-images" aria-hidden="true" /> Foto&apos;s beheren ({count})
          </button>
        )}
      </div>

      {editing && (
        <EditGalleryModal initialPhotos={photos} onClose={() => setEditing(false)} onSaved={onSaved} />
      )}
    </div>
  )
}
