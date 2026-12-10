import Link from 'next/link'
import EditableText from '@/components/editing/EditableText'

interface FooterProps {
  contactAddress?: string | null
  facebookUrl?: string | null
  instagramUrl?: string | null
}

export default function Footer({ contactAddress, facebookUrl, instagramUrl }: FooterProps) {
  const year = new Date().getFullYear()

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">

        {/* Kolom 1: Merk */}
        <div className="footer-col footer-col-brand">
          <span className="footer-brand-name">Kriko-M</span>
          <span className="footer-brand-sub">Scouts &mdash; Sint-Niklaas</span>
          <div className="footer-brand-divider"></div>
          <EditableText
            blockKey="footer.tagline"
            page="footer"
            defaultValue="Elke zondag paraat op het VP-plein!"
            className="footer-brand-desc"
          />
          {(facebookUrl || instagramUrl) && (
            <>
              <span className="footer-social-label">Volg ons</span>
              <div className="footer-social">
                {facebookUrl && (
                  <a href={facebookUrl} target="_blank" rel="noopener" aria-label="Facebook">
                    <i className="fab fa-facebook-f"></i>
                  </a>
                )}
                {instagramUrl && (
                  <a href={instagramUrl} target="_blank" rel="noopener" aria-label="Instagram">
                    <i className="fab fa-instagram"></i>
                  </a>
                )}
              </div>
            </>
          )}
        </div>

        {/* Kolom 2: Quick links */}
        <div className="footer-col">
          <span className="footer-col-title">Quick links</span>
          <ul className="footer-links">
            <li><Link href="/">Homepage</Link></li>
            <li><Link href="/kalender">Kalender</Link></li>
            <li><Link href="/echos">Kriko Echo</Link></li>
            <li><Link href="/verhuur">Verhuur lokaal</Link></li>
            <li><Link href="/webwinkel">Webwinkel</Link></li>
            <li><Link href="/inschrijven">Inschrijven</Link></li>
          </ul>
        </div>

        {/* Kolom 3: Takken */}
        <div className="footer-col">
          <span className="footer-col-title">Takken</span>
          <ul className="footer-links">
            <li><Link href="/takken/kapoenen">Kapoenen</Link></li>
            <li><Link href="/takken/welpen">Welpen</Link></li>
            <li><Link href="/takken/jonggivers">Jonggivers</Link></li>
            <li><Link href="/takken/givers">Givers</Link></li>
          </ul>
        </div>

        {/* Kolom 4: Contact */}
        <div className="footer-col">
          <span className="footer-col-title">Contact</span>
          <Link href="/contact" className="footer-contact-btn">
            <i className="fas fa-envelope"></i> Contacteer ons
          </Link>
          {contactAddress && (
            <ul className="footer-links">
              <li style={{ fontSize: '0.85rem' }}>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contactAddress)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#bbb' }}
                >
                  {contactAddress}
                </a>
              </li>
            </ul>
          )}
        </div>

      </div>

      <div className="site-footer-bottom">
        <span>&copy; {year} Scouts Kriko-M Sint-Niklaas</span>
        <span className="footer-legal-links">
          <Link href="/portaal">Login</Link>
          <span aria-hidden="true">&middot;</span>
          <Link href="/privacy">Privacyverklaring</Link>
          <span aria-hidden="true">&middot;</span>
          <Link href="/voorwaarden">Verkoopsvoorwaarden</Link>
        </span>
      </div>
    </footer>
  )
}
