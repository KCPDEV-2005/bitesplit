import { loadLocal, writeLocal } from './bill'
import { groupSplitUrl, readGroupSplit } from './groupSplit'
import type { GroupSplit } from './groupSplit'

interface LiveSplitEditor {
  id: string
  editKey: string
  version: number
  published?: boolean
}

const storageKey = (billId: string) => 'bitesplit:live-group:v1:' + billId

export function hasLiveSplit(billId: string) {
  return !!loadLocal<LiveSplitEditor | null>(storageKey(billId), null)?.published
}

export async function publishLiveSplit(billId: string, split: GroupSplit, create = false): Promise<string | null> {
  const page = new URL(window.location.href)
  const snapshot = groupSplitUrl(split, page.href)
  if (!snapshot) return null

  const key = storageKey(billId)
  const previous = loadLocal<LiveSplitEditor | null>(key, null)
  if (!previous && !create) return null

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 8000)
  try {
    const editor: LiveSplitEditor = previous ?? {
      id: crypto.randomUUID(),
      editKey: Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join(''),
      version: 0,
    }
    const next = { ...editor, version: Math.max(Date.now(), editor.version + 1) }
    if (!writeLocal(key, next)) return null

    const result = await fetch('/api/group-split', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: next.id, editKey: next.editKey, version: next.version, hash: new URL(snapshot).hash }),
      signal: controller.signal,
    })
    if (!result.ok || (await result.json()).ok !== true) return null
    const latest = loadLocal<LiveSplitEditor | null>(key, null)
    if (latest?.id === next.id && !latest.published) writeLocal(key, { ...latest, published: true })
    page.search = ''
    page.hash = 'live=' + next.id
    return page.href
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function fetchLiveSplit(id: string, signal: AbortSignal) {
  if (!/^[a-f0-9-]{36}$/.test(id)) return null
  const result = await fetch('/api/group-split?id=' + id, { signal, cache: 'no-store' })
  if (result.status === 404) return null
  if (!result.ok) throw new Error('Live split could not be loaded')
  const data = await result.json()
  return typeof data.hash === 'string' ? readGroupSplit(data.hash) : null
}
