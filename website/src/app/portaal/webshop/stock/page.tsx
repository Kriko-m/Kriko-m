import { redirect } from 'next/navigation'

// Voorraad zit nu samen met de artikelen op de pagina Producten.
export default function WebshopStockPage() {
  redirect('/portaal/webshop/artikelen')
}
