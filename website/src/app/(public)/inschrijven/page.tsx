import type { Metadata } from 'next'
import { getSettings } from '@/lib/db'
import InschrijvenClient from './InschrijvenClient'

export const metadata: Metadata = {
  title: 'Inschrijven',
  description: 'Schrijf je in bij Kriko-m. Informatie en stappenplan voor nieuwe en bestaande leden.',
}

export default async function InschrijvenPage() {
  const settings = await getSettings()

  const email = settings?.contact_email ?? ''
  const lidgeld = Number(settings?.reg_fee_first) || null

  return (
    <>
      {/* Hero Banner */}
      <section className="tak-hero primair hero-inschrijven">
        <div className="container">
          <h1 className="tak-hero-title">Inschrijven</h1>
        </div>
      </section>

      {/* Main Content Layout */}
      <section className="section container section--no-top">
        <InschrijvenClient
          email={email}
          bankIban={settings?.bank_iban ?? ''}
          bankHolder={settings?.bank_holder ?? ''}
          lidgeld={lidgeld}
          inschrijfUrl={settings?.groepsadmin_inschrijf_url ?? ''}
        />
      </section>
    </>
  )
}
