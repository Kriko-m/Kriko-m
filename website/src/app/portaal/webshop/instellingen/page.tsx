import { redirect } from 'next/navigation'

// De webshop-instellingen staan nu als tab in Instellingen.
export default function WebshopInstellingenPage() {
  redirect('/portaal/instellingen?tab=webshop')
}
