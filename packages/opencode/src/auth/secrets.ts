export type SecretsBackend = {
  get(input: { service: string; name: string }): Promise<string | null>
  set(input: { service: string; name: string; value: string }): Promise<void>
  delete(input: { service: string; name: string }): Promise<boolean>
}

function hasBunSecrets(): boolean {
  return typeof (Bun as any)?.secrets?.get === "function" && typeof (Bun as any)?.secrets?.set === "function"
}

function createDefaultBackend(): SecretsBackend {
  if (!hasBunSecrets()) {
    throw new Error("Bun.secrets is not available in this runtime.")
  }

  return {
    async get(input) {
      return Bun.secrets.get({ service: input.service, name: input.name })
    },
    async set(input) {
      await Bun.secrets.set({ service: input.service, name: input.name, value: input.value })
    },
    async delete(input) {
      return Bun.secrets.delete({ service: input.service, name: input.name })
    },
  }
}

let backend: SecretsBackend | undefined

export function getSecretsBackend(): SecretsBackend {
  backend ??= createDefaultBackend()
  return backend
}

export function setSecretsBackend(next: SecretsBackend): void {
  backend = next
}

export class MemorySecretsBackend implements SecretsBackend {
  readonly #store = new Map<string, string>()

  #key(service: string, name: string): string {
    return `${service}\u0000${name}`
  }

  async get(input: { service: string; name: string }): Promise<string | null> {
    return this.#store.get(this.#key(input.service, input.name)) ?? null
  }

  async set(input: { service: string; name: string; value: string }): Promise<void> {
    this.#store.set(this.#key(input.service, input.name), input.value)
  }

  async delete(input: { service: string; name: string }): Promise<boolean> {
    return this.#store.delete(this.#key(input.service, input.name))
  }
}

