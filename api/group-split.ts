import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

type Request = IncomingMessage & { body?: unknown }

const groupIdPattern = /^[a-f0-9-]{36}$/
const editKeyPattern = /^[a-f0-9]{64}$/

// Compare and write in one Redis operation so delayed requests cannot undo a newer edit.
const writeGroup = `
local current = redis.call('GET', KEYS[1])
if current then
  local existing = cjson.decode(current)
  if existing.owner ~= ARGV[1] then return -1 end
  local incoming = cjson.decode(ARGV[2])
  if incoming.version < existing.version then return -2 end
  if incoming.version == existing.version then
    if incoming.hash == existing.hash then return 1 end
    return -2
  end
end
redis.call('SET', KEYS[1], ARGV[2])
return 1
`

function respond(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

export default async function handler(req: Request, res: ServerResponse) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!redisUrl || !redisToken) {
    return respond(res, 503, { error: 'Live split storage is unavailable.' })
  }

  async function redis(command: string[]) {
    const result = await fetch(redisUrl!, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redisToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(6000),
    })
    if (!result.ok) throw new Error('Storage request failed')
    const data = await result.json()
    if (data.error) throw new Error('Storage command failed')
    return data.result
  }

  try {
    if (req.method === 'GET') {
      const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id') ?? ''
      if (!groupIdPattern.test(id)) return respond(res, 400, { error: 'Invalid group link.' })
      const record = await redis(['GET', `bitesplit:group:v1:${id}`])
      if (!record) return respond(res, 404, { error: 'Group split unavailable.' })
      return respond(res, 200, { hash: JSON.parse(record).hash })
    }

    if (req.method !== 'POST') return respond(res, 405, { error: 'Method not supported.' })

    let body = req.body
    if (typeof body === 'string') {
      if (body.length > 32768) return respond(res, 413, { error: 'Split is too large.' })
      try {
        body = JSON.parse(body)
      } catch {
        return respond(res, 400, { error: 'Invalid group split.' })
      }
    }
    if (!body || typeof body !== 'object') return respond(res, 400, { error: 'Invalid group split.' })
    const { id, editKey, hash, version } = body as Record<string, unknown>
    if (typeof id !== 'string' || !groupIdPattern.test(id)
      || typeof editKey !== 'string' || !editKeyPattern.test(editKey)
      || typeof hash !== 'string' || !hash.startsWith('#split=1&') || hash.length > 16000
      || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
      return respond(res, 400, { error: 'Invalid group split.' })
    }

    const owner = createHash('sha256').update(editKey).digest('hex')
    const record = JSON.stringify({ owner, hash, version })
    const result = await redis(['EVAL', writeGroup, '1', `bitesplit:group:v1:${id}`, owner, record])
    if (result === -1) return respond(res, 403, { error: 'This browser cannot edit the group split.' })
    if (result === -2) return respond(res, 409, { error: 'A newer version was already saved.' })
    return respond(res, 200, { ok: true })
  } catch {
    return respond(res, 502, { error: 'Live split storage could not be reached.' })
  }
}
