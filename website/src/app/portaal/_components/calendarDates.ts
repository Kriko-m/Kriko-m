// Datumhulpjes voor de portaalkalender.
//
// Kalenderdatums staan in de database als 'YYYY-MM-DD' (zonder tijdzone). We rekenen
// er altijd mee als LOKALE kalenderdagen. Nooit `new Date('YYYY-MM-DD')` (= middernacht
// UTC) mengen met lokale `setDate()` en `toISOString()` (= UTC): rond de klokwissel
// verschuift de dag dan, waardoor een dag dubbel staat en de laatste dag wegvalt.

const MAX_DAYS = 400 // vangnet tegen foute data (bv. een einddatum jaren later)

/** 'YYYY-MM-DD' → Date op lokale middernacht van die dag. */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

/** Date → 'YYYY-MM-DD' volgens de lokale kalender. */
export function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Alle dagen van start t/m end (inclusief), als 'YYYY-MM-DD'. Leeg als end vóór start ligt. */
export function eachDayBetween(start: string, end: string): string[] {
  const days: string[] = []
  const cur = parseLocalDate(start)
  if (Number.isNaN(cur.getTime())) return days
  const endKey = end.slice(0, 10)
  let key = toLocalDateStr(cur)
  while (key <= endKey && days.length < MAX_DAYS) {
    days.push(key)
    cur.setDate(cur.getDate() + 1)
    key = toLocalDateStr(cur)
  }
  return days
}
