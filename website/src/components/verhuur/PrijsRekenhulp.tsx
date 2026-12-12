'use client'

import { useState } from 'react'
import { estimatePrice, formatEuro, nightsLabel, type RentalPublicSettings } from '@/lib/verhuur'

type Props = Pick<RentalPublicSettings, 'price_pp_night' | 'min_persons' | 'max_persons' | 'forfaits' | 'deposit'>

/** Rekenhulp op /verhuur: aantal personen en nachten → geschatte huurprijs. */
export default function PrijsRekenhulp(settings: Props) {
  const [persons, setPersons] = useState(Math.max(settings.min_persons, 40))
  const [nights, setNights] = useState(2)
  const est = estimatePrice(settings, Math.min(persons, settings.max_persons || persons), nights)
  const belowMin = settings.min_persons > 0 && persons < settings.min_persons

  return (
    <div className="vh-calc">
      <div className="vh-calc-inputs">
        <label className="vh-calc-field">
          <span>Aantal personen</span>
          <input
            type="number"
            min={1}
            max={settings.max_persons || undefined}
            value={persons}
            onChange={e => setPersons(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
          />
        </label>
        <label className="vh-calc-field">
          <span>Aantal nachten</span>
          <input type="number" min={1} max={60} value={nights} onChange={e => setNights(Math.min(60, Math.max(1, Math.floor(Number(e.target.value) || 1))))} />
        </label>
      </div>

      <dl className="vh-calc-lines">
        <div>
          <dt>
            Huur: {est.chargedPersons} personen × {nightsLabel(est.nights)} × {formatEuro(settings.price_pp_night)}
            {belowMin && <small>Minimum {settings.min_persons} personen per nacht.</small>}
          </dt>
          <dd>{formatEuro(est.rent)}</dd>
        </div>
        {est.forfaits.map((f, i) => (
          <div key={i}>
            <dt>{f.label}</dt>
            <dd>{formatEuro(f.amount)}</dd>
          </div>
        ))}
        <div className="vh-calc-total">
          <dt>Totaal</dt>
          <dd>{formatEuro(est.total)}</dd>
        </div>
        {est.deposit > 0 && (
          <div className="vh-calc-deposit">
            <dt>Waarborg (krijg je terug, min verbruik en eventuele schade)</dt>
            <dd>{formatEuro(est.deposit)}</dd>
          </div>
        )}
      </dl>
      {settings.max_persons > 0 && persons > settings.max_persons && (
        <p className="vh-calc-note" role="alert">Het lokaal is voor maximaal {settings.max_persons} personen.</p>
      )}
      <p className="vh-calc-note">Dit is een schatting. De juiste prijs staat in het contract.</p>
    </div>
  )
}
