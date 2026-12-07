import { calculateShares, formatMoney, validUpi } from './bill'
import type { Bill } from './bill'

interface GroupMember {
  name: string
  amount: number
  paid: boolean
}

export interface GroupSplit {
  title: string
  payer: number
  upiId: string
  members: GroupMember[]
}

const maxSplitHashLength = 16000

export function groupSplitSnapshot(bill: Bill): GroupSplit | null {
  const shares = calculateShares(bill)
  const payer = shares.findIndex(friend => friend.id === bill.payerId)
  if (payer < 0) return null
  return {
    title: bill.title.trim() || 'Restaurant bill',
    payer,
    upiId: validUpi(bill.upiId) ? bill.upiId.trim() : '',
    members: shares.map(friend => ({ name: friend.name, amount: friend.total, paid: bill.paid.includes(friend.id) })),
  }
}

export function groupSplitUrl(split: GroupSplit, page: string) {
  const url = new URL(page)
  url.search = ''
  url.hash = new URLSearchParams({
    split: '1',
    bill: split.title,
    payer: String(split.payer),
    upi: split.upiId,
    members: JSON.stringify(split.members.map(member => [member.name, member.amount, member.paid])),
  }).toString()
  return url.hash.length <= maxSplitHashLength ? url.href : null
}

export function readGroupSplit(hash: string): GroupSplit | null {
  if (hash.length > maxSplitHashLength) return null
  const values = new URLSearchParams(hash.slice(1))
  const title = values.get('bill')?.trim() || 'Restaurant bill'
  const upiId = values.get('upi') ?? ''
  const rawPayer = values.get('payer') ?? ''
  const payer = Number(rawPayer)
  if (values.get('split') !== '1' || title.length > 70 || /[\r\n]/.test(title)) return null
  if (!/^\d+$/.test(rawPayer) || !Number.isSafeInteger(payer) || (upiId && !validUpi(upiId))) return null

  let rows: unknown
  try {
    rows = JSON.parse(values.get('members') ?? 'null')
  } catch {
    return null
  }
  if (!Array.isArray(rows) || rows.length < 2 || payer >= rows.length) return null

  const members: GroupMember[] = []
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3) return null
    const [name, amount, paid] = row
    if (typeof name !== 'string' || !name.trim() || name.length > 34 || /[\r\n]/.test(name)) return null
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0 || typeof paid !== 'boolean') return null
    members.push({ name: name.trim(), amount, paid })
  }

  const split = { title, payer, upiId: upiId.trim(), members }
  const { total } = groupAmounts(split)
  return Number.isSafeInteger(total) && total > 0 ? split : null
}

export function groupAmounts(split: GroupSplit) {
  let total = 0
  let pending = 0
  split.members.forEach((member, index) => {
    total += member.amount
    if (index !== split.payer && !member.paid) pending += member.amount
  })
  return { total, pending }
}

export function groupStatus(member: GroupMember, isPayer: boolean) {
  if (isPayer) return 'Paid the restaurant'
  if (!member.amount) return 'Nothing to pay'
  return member.paid ? 'Paid' : 'Pending'
}

export function groupSplitMessage(split: GroupSplit) {
  const { total, pending } = groupAmounts(split)
  const rows = split.members.map((member, index) =>
    `${member.name} — ${formatMoney(member.amount)} (${groupStatus(member, split.payer === index)})`,
  )
  return [
    `${split.title} · ${formatMoney(total)} total`,
    '',
    ...rows,
    '',
    `Left to collect: ${formatMoney(pending)}`,
    ...(split.upiId ? [`UPI ID for ${split.members[split.payer].name}: ${split.upiId}`] : []),
  ].join('\n')
}

export function whatsappShareUrl(message: string) {
  const params = new URLSearchParams({ text: message })
  return 'https://wa.me/?' + params.toString().replace(/\+/g, '%20')
}
