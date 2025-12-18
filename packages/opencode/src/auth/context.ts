import { AsyncLocalStorage } from "node:async_hooks"

type Store = {
  oauthRecordByProvider: Map<string, string>
}

const storage = new AsyncLocalStorage<Store>()

// Fallback for runtimes where ALS propagation is imperfect.
const fallback = {
  oauthRecordByProvider: new Map<string, string>(),
}

export function getOAuthRecordID(providerID: string): string | undefined {
  return storage.getStore()?.oauthRecordByProvider.get(providerID) ?? fallback.oauthRecordByProvider.get(providerID)
}

export async function withOAuthRecord<T>(
  providerID: string,
  recordID: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prevFallback = fallback.oauthRecordByProvider.get(providerID)
  fallback.oauthRecordByProvider.set(providerID, recordID)

  const current = storage.getStore()
  const next: Store = {
    oauthRecordByProvider: new Map(current?.oauthRecordByProvider ?? []),
  }
  next.oauthRecordByProvider.set(providerID, recordID)

  return storage.run(next, async () => {
    try {
      return await fn()
    } finally {
      if (prevFallback === undefined) fallback.oauthRecordByProvider.delete(providerID)
      else fallback.oauthRecordByProvider.set(providerID, prevFallback)
    }
  })
}

