import { formatMoney, upiLink, validUpi } from './bill'

export interface PaymentRequest {
  friend: string
  payer: string
  upiId: string
  amount: number
  title: string
}

export const upiApps = [
  { name: 'Google Pay', scheme: 'gpay', androidPackage: 'com.google.android.apps.nbu.paisa.user' },
  { name: 'PhonePe', scheme: 'phonepe', androidPackage: 'com.phonepe.app' },
  { name: 'Paytm', scheme: 'paytm', androidPackage: 'net.one97.paytm' },
] as const

export function upiAppLink(request: PaymentRequest, app: typeof upiApps[number], android: boolean) {
  const payment = upiLink(request.upiId, request.payer, request.amount, request.title).slice('upi://'.length)
  if (android) return `intent://${payment}#Intent;scheme=upi;package=${app.androidPackage};end`

  // PayU documents these iOS prefixes, and Google Pay lists its prefix separately.
  return `${app.scheme}://upi/${payment}`
}

export function paymentPageUrl(request: PaymentRequest, page: string) {
  const url = new URL(page)
  url.search = ''
  url.hash = new URLSearchParams({
    pay: '1',
    friend: request.friend,
    payer: request.payer,
    upi: request.upiId,
    amount: String(request.amount),
    bill: request.title,
  }).toString()
  return url.href
}

export function readPaymentRequest(hash: string): PaymentRequest | null {
  if (hash.length > 3100) return null
  const values = new URLSearchParams(hash.slice(1))
  const friend = values.get('friend')?.trim() ?? ''
  const payer = values.get('payer')?.trim() ?? ''
  const upiId = values.get('upi')?.trim() ?? ''
  const title = values.get('bill')?.trim() ?? ''
  const rawAmount = values.get('amount') ?? ''
  const amount = Number(rawAmount)

  if (values.get('pay') !== '1' || !friend || !payer || friend.length > 34 || payer.length > 34) return null
  if (!validUpi(upiId) || !/^[1-9]\d*$/.test(rawAmount) || !Number.isSafeInteger(amount) || title.length > 70) return null
  if (/[\r\n]/.test(friend + payer + title)) return null

  return { friend, payer, upiId, amount, title: title || 'Restaurant bill' }
}

export function canSharePaymentPage(page: URL) {
  return page.protocol === 'https:' &&
    !page.hostname.endsWith('.preview.chatgpt.site') &&
    page.hostname !== 'localhost' &&
    !page.hostname.endsWith('.localhost') &&
    page.hostname !== '127.0.0.1' &&
    page.hostname !== '[::1]'
}

export function paymentMessage(request: PaymentRequest) {
  return [
    `Hi ${request.friend}, your share for ${request.title} is ${formatMoney(request.amount)}.`,
    `Pay ${request.payer} via UPI at ${request.upiId}.`,
  ].join('\n')
}
