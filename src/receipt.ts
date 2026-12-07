import { newItem, readMoney } from './bill'
import type { Item } from './bill'

const amountAtEnd = /(?<![\p{L}\d.,/])(?:₹\s*|(?:rs\.?|inr)\s*)?(-?\d[\d,]*(?:\.\d{1,2})?)\s*(?:[/-]+)?\s*$/iu
const excluded = /^(?:qty\b|quantity\b|item(?:s| name)?\s+(?:qty|quantity|rate|amount)\b|date\b|time\b|receipt\b|invoice\b|order\b|token\b|table\b|bill\b|cashier\b|server\b|guest\b|phone\b|tel\b|gstin\b|fssai\b|hsn\b|sac\b|card\b|cash\b|upi\b|paid\b|change\b|balance\b|round(?:ing| off)\b|thank\b|\S+@)/i

export function parseReceipt(text: string) {
  const items: Item[] = []
  const lines = text.split(/\r?\n/).map(line => line.replace(/[|\t]+/g, ' ').trim()).filter(Boolean)
  const hasQuantityColumn = lines.some(line => /\b(?:qty|quantity)\b/i.test(line))
  const taxes = { components: 0, aggregate: 0, other: 0 }
  let discount = 0
  let rounding = 0
  let total: number | null = null

  for (const line of lines) {
    const amount = line.match(amountAtEnd)
    if (!amount || amount.index === undefined) continue
    let label = line.slice(0, amount.index)
      .replace(/[\s.:=-]+$/, '')
      .replace(/\s*\((?:₹|inr|rs\.?)\)$/i, '')
      .trim()
    if (!label || !/\p{L}/u.test(label)) continue
    const value = readMoney(amount[1].replace(/^-/, ''))
    if (value === null) continue

    if (/^(?:sub\s*total|total\s*(?:item|qty|quantity|saving))/i.test(label)) continue
    if (/\bdiscount\b|^promo\b|^coupon\b/i.test(label)) {
      discount += value
      continue
    }
    if (/^(?:round[\s-]*off|rounding)\b/i.test(label)) {
      rounding += amount[1].startsWith('-') ? -value : value
      continue
    }
    if (/^(?:cgst|sgst|ugst|igst|utgst)\b/i.test(label)) {
      taxes.components += value
      continue
    }
    if (/^(?:(?:total\s+)?(?:gst|tax)(?:es)?\b|total tax\b)/i.test(label)) {
      taxes.aggregate = value
      continue
    }
    if (/^(?:vat|cess|tip|service(?:\s+charge)?|pack(?:ing|aging)|delivery)\b/i.test(label)) {
      taxes.other += value
      continue
    }
    if (/^(?:(?:grand|net|bill|final)\s*total|(?:total\s*)?(?:amount\s*)?payable|total(?:\s*(?:due|amount|payable))?|amount\s*due|to\s*pay|net\s*(?:amount|payable))$/i.test(label)) {
      total = value
      continue
    }
    if (excluded.test(label) || amount[1].startsWith('-')) continue
    if (/\b(?:address|mobile|contact|tax invoice|gstin|fssai)\b/i.test(label)) continue
    if (amount[1].replace(/[,\.]/g, '').length > 7) continue

    let quantity = '1'
    const quantityAndRate = label.match(/\s+(\d{1,3})\s+(\d[\d,]*(?:\.\d{1,2})?)$/)
    if (quantityAndRate && Math.abs(Number(quantityAndRate[1]) * (readMoney(quantityAndRate[2]) ?? 0) - value) <= 2) {
      quantity = quantityAndRate[1]
      label = label.slice(0, quantityAndRate.index)
    } else {
      const prefix = label.match(/^(\d{1,3})\s*(?:[x×]\s*|\s+)(?=\p{L})/iu)
      const suffix = label.match(/(?:\s+[x×]\s*|\s+)(\d{1,3})$/i)
      if (prefix) {
        quantity = prefix[1]
        label = label.slice(prefix[0].length)
        const rate = label.match(amountAtEnd)
        if (rate && Math.abs(Number(quantity) * (readMoney(rate[1]) ?? 0) - value) <= 2) {
          label = label.slice(0, rate.index).trim()
        }
      } else if (suffix && (hasQuantityColumn || /[x×]/i.test(suffix[0])) && Number(suffix[1]) <= 50) {
        quantity = suffix[1]
        label = label.slice(0, suffix.index)
      }
    }
    label = label.replace(/^\d{1,3}[.)]\s*/, '').replace(/^[^\p{L}\p{N}]+/u, '').trim()
    if (label && /\p{L}/u.test(label)) {
      items.push(newItem(label, String(Math.max(1, Number(quantity))), (value / 100).toFixed(2)))
    }
  }
  const fees = (taxes.components || taxes.aggregate) + taxes.other + Math.max(0, rounding)
  discount += Math.max(0, -rounding)
  return {
    items,
    fees: fees ? (fees / 100).toFixed(2) : '',
    discount: discount ? (discount / 100).toFixed(2) : '',
    receiptTotal: total,
  }
}

async function prepareImage(file: File) {
  const url = URL.createObjectURL(file)
  const img = new Image()
  try {
    img.src = url
    await img.decode()
    const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image tools are unavailable')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function scanReceipt(file: File, onProgress: (value: number) => void, signal: AbortSignal) {
  const image = await prepareImage(file)
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  signal.throwIfAborted()
  const assets = new URL(import.meta.env.BASE_URL + 'ocr/', document.baseURI)
  let rejectWorker: (reason: unknown) => void = () => {}
  const workerError = new Promise<never>((_, reject) => { rejectWorker = reject })
  const abort = () => rejectWorker(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  const initialize = createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: new URL('worker.min.js', assets).href,
    corePath: assets.href,
    langPath: assets.href,
    workerBlobURL: false,
    errorHandler: rejectWorker,
    logger: ({ status, progress }) => {
      if (signal.aborted) return
      if (status === 'recognizing text') onProgress(30 + Math.round(progress * 69))
      else if (status === 'loading language traineddata') onProgress(15 + Math.round(progress * 10))
      else if (status === 'initializing api') onProgress(28)
      else if (status === 'loaded tesseract core') onProgress(12)
    },
  }).then(async worker => {
    if (signal.aborted) {
      await worker.terminate()
      signal.throwIfAborted()
    }
    return worker
  })

  try {
    const worker = await Promise.race([initialize, workerError])
    try {
      const result = await Promise.race([
        (async () => {
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
          return worker.recognize(image)
        })(),
        workerError,
      ])
      return parseReceipt(result.data.text)
    } finally {
      await worker.terminate()
    }
  } finally {
    signal.removeEventListener('abort', abort)
  }
}
