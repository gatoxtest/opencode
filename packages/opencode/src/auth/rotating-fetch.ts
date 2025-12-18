import { Auth } from "./index"
import { withOAuthRecord } from "./context"

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 30_000

function parseRetryAfterMs(response: Response): number | undefined {
  const value = response.headers.get("retry-after") ?? response.headers.get("Retry-After")
  if (!value) return undefined

  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds) * 1000

  const dateMs = Date.parse(value)
  if (!Number.isNaN(dateMs)) return Math.max(0, dateMs - Date.now())

  return undefined
}

function isAuthExpiredStatus(status: number): boolean {
  return status === 401 || status === 403
}

export function createOAuthRotatingFetch<TFetch extends (input: any, init?: any) => Promise<Response>>(
  fetchFn: TFetch,
  opts: {
    providerID: string
    namespace?: string
    maxAttempts?: number
  },
): TFetch {
  const namespace = (opts.namespace ?? "default").trim() || "default"

  return (async (input: any, init?: any) => {
    const records = await Auth.OAuthPool.list(opts.providerID, namespace)
    if (records.length === 0) return fetchFn(input, init)

    const orderedIDs = await Auth.OAuthPool.orderedIDs(opts.providerID, namespace)
    if (orderedIDs.length <= 1) return fetchFn(input, init)

    const recordByID = new Map(records.map((r) => [r.id, r]))
    const candidates = orderedIDs.filter((id) => recordByID.has(id))
    const maxAttempts = Math.max(1, opts.maxAttempts ?? candidates.length)

    const attempted = new Set<string>()
    const refreshed = new Set<string>()
    let lastResponse: Response | undefined
    let lastError: unknown

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const now = Date.now()

      const nextID =
        candidates.find((id) => {
          if (attempted.has(id)) return false
          const cooldownUntil = recordByID.get(id)?.health.cooldownUntil
          return !cooldownUntil || cooldownUntil <= now
        }) ?? candidates.find((id) => !attempted.has(id))

      if (!nextID) break
      attempted.add(nextID)

      const run = () => withOAuthRecord(opts.providerID, nextID, () => fetchFn(input, init ?? {}))

      let response: Response
      try {
        response = await run()
      } catch (e) {
        lastError = e
        await Auth.OAuthPool.recordOutcome({
          providerID: opts.providerID,
          recordID: nextID,
          statusCode: 0,
          ok: false,
        })
        await Auth.OAuthPool.moveToBack(opts.providerID, namespace, nextID)
        continue
      }

      lastResponse = response
      if (response.ok) {
        await Auth.OAuthPool.recordOutcome({
          providerID: opts.providerID,
          recordID: nextID,
          statusCode: response.status,
          ok: true,
        })
        return response
      }

      if (response.status === 429) {
        const cooldownMs = parseRetryAfterMs(response) ?? DEFAULT_RATE_LIMIT_COOLDOWN_MS
        await Auth.OAuthPool.recordOutcome({
          providerID: opts.providerID,
          recordID: nextID,
          statusCode: response.status,
          ok: false,
          cooldownUntil: Date.now() + cooldownMs,
        })
        await Auth.OAuthPool.moveToBack(opts.providerID, namespace, nextID)
        continue
      }

      if (isAuthExpiredStatus(response.status) && !refreshed.has(nextID)) {
        refreshed.add(nextID)

        await Auth.OAuthPool.markAccessExpired(opts.providerID, namespace, nextID)

        try {
          const retry = await run()
          lastResponse = retry
          if (retry.ok) {
            await Auth.OAuthPool.recordOutcome({
              providerID: opts.providerID,
              recordID: nextID,
              statusCode: retry.status,
              ok: true,
            })
            return retry
          }

          if (retry.status === 429) {
            const cooldownMs = parseRetryAfterMs(retry) ?? DEFAULT_RATE_LIMIT_COOLDOWN_MS
            await Auth.OAuthPool.recordOutcome({
              providerID: opts.providerID,
              recordID: nextID,
              statusCode: retry.status,
              ok: false,
              cooldownUntil: Date.now() + cooldownMs,
            })
            await Auth.OAuthPool.moveToBack(opts.providerID, namespace, nextID)
            continue
          }

          await Auth.OAuthPool.recordOutcome({
            providerID: opts.providerID,
            recordID: nextID,
            statusCode: retry.status,
            ok: false,
          })
          await Auth.OAuthPool.moveToBack(opts.providerID, namespace, nextID)
          continue
        } catch (e) {
          lastError = e
          await Auth.OAuthPool.recordOutcome({
            providerID: opts.providerID,
            recordID: nextID,
            statusCode: 0,
            ok: false,
          })
        }

        await Auth.OAuthPool.moveToBack(opts.providerID, namespace, nextID)
        continue
      }

      await Auth.OAuthPool.recordOutcome({
        providerID: opts.providerID,
        recordID: nextID,
        statusCode: response.status,
        ok: false,
      })
      return response
    }

    if (lastResponse) return lastResponse
    if (lastError) throw lastError
    return fetchFn(input, init)
  }) as TFetch
}
