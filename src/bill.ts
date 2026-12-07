export interface Item {
  id: string
  name: string
  quantity: string
  amount: string
}

export interface Friend {
  id: string
  name: string
}

export interface Bill {
  id: string
  title: string
  step: number
  items: Item[]
  friends: Friend[]
  portions: Record<string, Record<string, number>>
  fees: string
  discount: string
  receiptTotal: number | null
  payerId: string
  upiId: string
  paid: string[]
}

export interface SavedBill {
  bill: Bill
  savedAt: string
}

export const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
})

export const formatMoney = (paise: number) => currency.format(paise / 100)
export const makeId = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)

export function readMoney(value: string): number | null {
  const raw = value.trim()
  if (raw.includes(',') && !/^\d{1,3}(?:(?:,\d{3})+|(?:,\d{2})+,\d{3})(?:\.\d{0,2})?$/.test(raw)) return null
  const clean = raw.replace(/,/g, '')
  if (!/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(clean)) return null
  const [whole, fraction = ''] = clean.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function newItem(name = '', quantity = '1', amount = ''): Item {
  return { id: makeId(), name, quantity, amount }
}

export function newBill(): Bill {
  return {
    id: makeId(),
    title: '',
    step: 0,
    items: [],
    friends: [],
    portions: {},
    fees: '',
    discount: '',
    receiptTotal: null,
    payerId: '',
    upiId: '',
    paid: [],
  }
}

export function sampleBill(): Bill {
  const friends = ['Aanya', 'Dev', 'Isha', 'Kabir'].map(name => ({ id: makeId(), name }))
  const items = [
    newItem('Chicken biryani', '2', '590'),
    newItem('Paneer tikka', '2', '380'),
    newItem('Butter naan', '1', '108'),
    newItem('Fresh lime soda', '1', '80'),
    newItem('Craft beer', '2', '376'),
  ]
  const [aanya, dev, isha, kabir] = friends
  return {
    ...newBill(),
    title: 'Saturday dinner',
    step: 1,
    items,
    friends,
    portions: {
      [items[0].id]: { [aanya.id]: 1, [kabir.id]: 1 },
      [items[1].id]: { [aanya.id]: 1, [isha.id]: 1 },
      [items[2].id]: { [dev.id]: 1 },
      [items[3].id]: { [dev.id]: 1 },
      [items[4].id]: { [aanya.id]: 1, [kabir.id]: 1 },
    },
    receiptTotal: 153400,
    payerId: aanya.id,
  }
}

export function billAmounts(bill: Bill) {
  const subtotal = bill.items.reduce((sum, item) => sum + (readMoney(item.amount) ?? 0), 0)
  const fees = readMoney(bill.fees) ?? 0
  const discount = readMoney(bill.discount) ?? 0
  return { subtotal, fees, discount, total: subtotal + fees - discount }
}

export function reviewError(bill: Bill) {
  if (!bill.items.length) return 'Add at least one item to the bill.'
  if (bill.items.some(item => !item.name.trim())) return 'Give each item a name.'
  if (bill.items.some(item => !/^\d{1,4}$/.test(item.quantity) || Number(item.quantity) < 1)) {
    return 'Enter a whole quantity of at least 1 for each item.'
  }
  if (bill.items.some(item => readMoney(item.amount) === null)) {
    return 'Enter a valid amount for each item, with up to two decimal places.'
  }
  if ([bill.fees, bill.discount].some(value => value.trim() && readMoney(value) === null)) {
    return 'Enter valid amounts for taxes, fees, and discounts.'
  }
  if (billAmounts(bill).total <= 0) return 'The bill total must be greater than ₹0.'
  return ''
}

export function itemPeople(bill: Bill, item: Item) {
  return bill.friends.filter(friend => (bill.portions[item.id]?.[friend.id] ?? 0) > 0)
}

// Largest-remainder allocation keeps every line and the final bill exact to the paise.
function apportion(amount: number, weights: number[]) {
  const sum = weights.reduce((total, weight) => total + weight, 0)
  if (!sum) return weights.map(() => 0)
  const divisor = BigInt(sum)
  const shares = weights.map((weight, index) => {
    const product = BigInt(Math.abs(amount)) * BigInt(weight)
    return { index, share: Number(product / divisor), remainder: Number(product % divisor) }
  })
  let remainder = Math.abs(amount) - shares.reduce((total, entry) => total + entry.share, 0)
  const result = weights.map(() => 0)
  for (const entry of shares.sort((a, b) => b.remainder - a.remainder || a.index - b.index)) {
    result[entry.index] = (entry.share + (remainder-- > 0 ? 1 : 0)) * Math.sign(amount)
  }
  return result
}

export function calculateShares(bill: Bill) {
  const meals = bill.friends.map(() => 0)
  const lines = bill.friends.map((): { id: string; name: string; amount: number }[] => [])
  for (const item of bill.items) {
    const weights = bill.friends.map(friend => bill.portions[item.id]?.[friend.id] ?? 0)
    const amounts = apportion(readMoney(item.amount) ?? 0, weights)
    amounts.forEach((amount, index) => {
      meals[index] += amount
      if (weights[index]) lines[index].push({ id: item.id, name: item.name, amount })
    })
  }
  const { fees, discount } = billAmounts(bill)
  const weights = meals.some(Boolean) ? meals : bill.friends.map(friend =>
    bill.items.some(item => bill.portions[item.id]?.[friend.id]) ? 1 : 0,
  )
  const extras = apportion(fees - discount, weights)
  return bill.friends.map((friend, index) => ({
    ...friend,
    lines: lines[index],
    adjustment: extras[index],
    total: meals[index] + extras[index],
  }))
}

export function paymentProgress(bill: Bill, shares = calculateShares(bill)) {
  const payable = shares.filter(friend => friend.id !== bill.payerId && friend.total > 0)
  const pending = payable.filter(friend => !bill.paid.includes(friend.id))
  return {
    count: payable.length,
    received: payable.length - pending.length,
    pending: pending.length,
    remaining: pending.reduce((total, friend) => total + friend.total, 0),
  }
}

export function validUpi(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,127}@[a-zA-Z0-9][a-zA-Z0-9.-]{1,63}$/.test(value.trim())
}

export function upiLink(address: string, payer: string, amount: number, title: string) {
  const fields = {
    pa: address.trim(),
    pn: payer.trim(),
    am: (amount / 100).toFixed(2),
    cu: 'INR',
    tn: title.trim().slice(0, 60) || 'BiteSplit',
  }
  return 'upi://pay?' + new URLSearchParams(fields).toString().replace(/\+/g, '%20')
}

export function loadLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) as T : fallback
  } catch {
    return fallback
  }
}

export function writeLocal<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
