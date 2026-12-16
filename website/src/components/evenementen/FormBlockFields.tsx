'use client'

import type { ReactNode } from 'react'
import { formatPrice } from '@/lib/utils'
import {
  MAX_QTY,
  formBlocks,
  optionPrice,
  type BlockOption,
  type FormBlock,
  type FormValues,
} from '@/lib/evenementen'

interface Props {
  blocks: FormBlock[]
  values: FormValues
  onChange: (blockId: string, value: unknown) => void
  /** Inhoud van het vaste blok "Jouw gegevens" (voornaam, naam, e-mail): de ouder houdt die bij. */
  renderGegevens: () => ReactNode
}

/**
 * De blokken van een inschrijfformulier als kaarten (zoals Google Forms), zonder "Na het inschrijven".
 * Gebruikt door het publieke formulier, het voorbeeld en "Manueel toevoegen" in het portaal.
 */
export default function FormBlockFields({ blocks, values, onChange, renderGegevens }: Props) {
  function priceTag(block: FormBlock, option?: BlockOption) {
    const price = option ? optionPrice(block, option) : block.price
    if (block.price_mode === 'geen' || price <= 0) return null
    return <span className="ev-opt-price">{formatPrice(price)}</span>
  }

  function renderStepper(label: string, value: number, set: (n: number) => void) {
    const clamp = (n: number) => Math.max(0, Math.min(MAX_QTY, Math.floor(n) || 0))
    return (
      <span className="ev-stepper">
        <button type="button" onClick={() => set(clamp(value - 1))} disabled={value <= 0} aria-label={`Eén ${label} minder`}>
          <i className="fa-solid fa-minus" />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_QTY}
          value={value}
          onChange={e => set(clamp(Number(e.target.value)))}
          onFocus={e => e.target.select()}
          aria-label={`Aantal ${label}`}
        />
        <button type="button" onClick={() => set(clamp(value + 1))} disabled={value >= MAX_QTY} aria-label={`Eén ${label} meer`}>
          <i className="fa-solid fa-plus" />
        </button>
      </span>
    )
  }

  function renderBody(block: FormBlock, titleId: string) {
    const raw = values[block.id]
    const text = typeof raw === 'string' ? raw : ''

    switch (block.type) {
      case 'tekst':
        return block.price_mode === 'zelfde' && block.price > 0
          ? <div className="ev-q-body ev-fixed"><span>Vast bedrag</span>{priceTag(block)}</div>
          : null

      case 'meerkeuze':
        return (
          <div className="ev-q-body ev-opts" role="radiogroup" aria-labelledby={titleId}>
            {block.options.map(o => (
              <label key={o.id} className={`ev-opt${text === o.id ? ' is-on' : ''}`}>
                <input type="radio" name={block.id} checked={text === o.id} onChange={() => onChange(block.id, o.id)} />
                <span className="ev-opt-label">{o.label}</span>
                {priceTag(block, o)}
              </label>
            ))}
            {!block.required && text && (
              <button type="button" className="ev-clear" onClick={() => onChange(block.id, '')}>Keuze wissen</button>
            )}
          </div>
        )

      case 'keuzelijst':
        return (
          <div className="ev-q-body">
            <select className="ev-input" value={text} onChange={e => onChange(block.id, e.target.value)} aria-labelledby={titleId}>
              <option value="">Kies…</option>
              {block.options.map(o => {
                const price = optionPrice(block, o)
                return <option key={o.id} value={o.id}>{o.label}{price > 0 ? ` (${formatPrice(price)})` : ''}</option>
              })}
            </select>
          </div>
        )

      case 'selectie': {
        if (block.quantities) {
          const qty = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, number> : {}
          return (
            <div className="ev-q-body ev-opts" role="group" aria-labelledby={titleId}>
              {block.options.map(o => {
                const n = Number(qty[o.id]) || 0
                return (
                  <div key={o.id} className={`ev-opt ev-opt--qty${n > 0 ? ' is-on' : ''}`}>
                    <span className="ev-opt-label">{o.label}</span>
                    {priceTag(block, o)}
                    {renderStepper(o.label, n, v => onChange(block.id, { ...qty, [o.id]: v }))}
                  </div>
                )
              })}
            </div>
          )
        }
        const checked = Array.isArray(raw) ? raw as string[] : []
        return (
          <div className="ev-q-body ev-opts" role="group" aria-labelledby={titleId}>
            {block.options.map(o => {
              const on = checked.includes(o.id)
              return (
                <label key={o.id} className={`ev-opt${on ? ' is-on' : ''}`}>
                  <input type="checkbox" checked={on} onChange={() => onChange(block.id, on ? checked.filter(id => id !== o.id) : [...checked, o.id])} />
                  <span className="ev-opt-label">{o.label}</span>
                  {priceTag(block, o)}
                </label>
              )
            })}
          </div>
        )
      }

      case 'getal': {
        const n = Number(raw) || 0
        return (
          <div className={`ev-q-body ev-opt ev-opt--qty${n > 0 ? ' is-on' : ''}`}>
            <span className="ev-opt-label">{block.price_mode === 'zelfde' && block.price > 0 ? 'per stuk' : 'Aantal'}</span>
            {priceTag(block)}
            {renderStepper(block.title || 'stuk', n, v => onChange(block.id, v))}
          </div>
        )
      }

      case 'lang':
        return (
          <div className="ev-q-body">
            <textarea className="ev-input" rows={3} maxLength={1000} value={text} onChange={e => onChange(block.id, e.target.value)} aria-labelledby={titleId} placeholder="Jouw antwoord" />
          </div>
        )

      case 'telefoon':
        return (
          <div className="ev-q-body">
            <input className="ev-input" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={text} onChange={e => onChange(block.id, e.target.value)} aria-labelledby={titleId} placeholder="bv. 0470 12 34 56" />
          </div>
        )

      case 'email':
        return (
          <div className="ev-q-body">
            <input className="ev-input" type="email" maxLength={160} value={text} onChange={e => onChange(block.id, e.target.value)} aria-labelledby={titleId} placeholder="naam@voorbeeld.be" />
          </div>
        )

      case 'datum':
        return (
          <div className="ev-q-body">
            <input className="ev-input ev-input--date" type="date" value={text} onChange={e => onChange(block.id, e.target.value)} aria-labelledby={titleId} />
          </div>
        )

      default:
        return (
          <div className="ev-q-body">
            <input className="ev-input" maxLength={200} value={text} onChange={e => onChange(block.id, e.target.value)} aria-labelledby={titleId} placeholder="Jouw antwoord" />
          </div>
        )
    }
  }

  return (
    <>
      {formBlocks(blocks).map(block => {
        const titleId = `q-${block.id}`
        if (block.type === 'gegevens') {
          return (
            <section key={block.id} className="ev-card ev-q" role="group" aria-labelledby={titleId}>
              <h2 className="ev-q-title" id={titleId}>Jouw gegevens</h2>
              {renderGegevens()}
            </section>
          )
        }
        return (
          <section key={block.id} className={`ev-card ev-q${block.type === 'tekst' ? ' ev-q--text' : ''}`}>
            {block.title && (
              <h2 id={titleId} className="ev-q-title">
                {block.title}
                {block.required && <span className="ev-req" aria-label="verplicht"> *</span>}
              </h2>
            )}
            {block.description && <p className="ev-q-desc">{block.description}</p>}
            {renderBody(block, titleId)}
          </section>
        )
      })}
    </>
  )
}
