// Gedeelde constanten — voorheen verspreid over meerdere bestanden.

export const TAKKEN = ['kapoenen', 'welpen', 'jonggivers', 'givers'] as const
export type Tak = (typeof TAKKEN)[number]

// Tabs in het leiding-portaal (volgorde = sidebar-volgorde).
// De 4 leeftijdstakken + 'groepsleiding' (beheerstak) + 'opslag'.
export const PORTAAL_TAKKEN = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'groepsleiding', 'opslag'] as const
export type PortaalTak = (typeof PORTAAL_TAKKEN)[number]

export const LEIDINGBEHEER_KOLOMMEN = ['kapoenen', 'welpen', 'jonggivers', 'givers'] as const
export type LeidingbeheerKolom = (typeof LEIDINGBEHEER_KOLOMMEN)[number]

export const LEIDINGBEHEER_ALLE_TAKKEN = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'groepsleiding', 'opslag'] as const
export type LeidingbeheerTak = (typeof LEIDINGBEHEER_ALLE_TAKKEN)[number]

export const TAK_NAMEN: Record<string, string> = {
  opslag: 'Opslag (inactief)',
  kapoenen: 'Kapoenen',
  welpen: 'Welpen',
  jonggivers: 'Jonggivers',
  givers: 'Givers',
  groepsleiding: 'Groepsleiding',
  alle: 'Alle takken',
}

export const TAK_KLEUREN: Record<string, string> = {
  opslag: '#64748B',
  kapoenen: '#F4C842',
  welpen: '#5D9E6C',
  jonggivers: '#E07B1A',
  givers: '#1A3FB5',
  groepsleiding: '#650B19', // bordeaux
  alle: '#1A3D2A',
}

// Audience-tags voor kalender (wie de activiteit betreft).
// 'groep' = publiek op de website-kalender (enkel groepsleiding mag toekennen).
// 'grl'   = exclusief voor groepsleiding (verborgen voor gewone leiding).
export const AUDIENCE_TAGS = ['groep', 'leiding', 'grl', 'kapoenen', 'welpen', 'jonggivers', 'givers'] as const

export const AUDIENCE_NAMEN: Record<string, string> = {
  leiding: 'Leiding',
  kapoenen: 'Kapoenen',
  welpen: 'Welpen',
  jonggivers: 'Jonggivers',
  givers: 'Givers',
  groep: 'Groep',
  grl: 'GRL',
}

// Kleuren per audience-tag specifiek voor het leidingsportaal
export const PORTAAL_AUDIENCE_KLEUREN: Record<string, string> = {
  ...TAK_KLEUREN,
  groep: '#85172A',   // lichter bordeaux (Groep in leidingsportaal)
  leiding: '#2B4C8C', // lichter donkerblauw (Leiding in leidingsportaal)
  grl: '#1E7E52',     // groen (GRL)
}

export const MAANDEN: Record<number, string> = {
  1: 'januari',
  2: 'februari',
  3: 'maart',
  4: 'april',
  5: 'mei',
  6: 'juni',
  7: 'juli',
  8: 'augustus',
  9: 'september',
  10: 'oktober',
  11: 'november',
  12: 'december',
}
