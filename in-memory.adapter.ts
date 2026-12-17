/**
 * In-memory storage adapter for tests
 * Keeps values in memory so tests do not depend on browser storage.
 */
export class InMemoryStorage {
  private storage: Map<string, string> = new Map()

  set(key: string, value: string): void {
    this.storage.set(key, value)
  }

  get(key: string): string | undefined {
    return this.storage.get(key)
  }

  has(key: string): boolean {
    return this.storage.has(key)
  }

  remove(key: string): void {
    this.storage.delete(key)
  }

  clear(): void {
    this.storage.clear()
  }

  getAll(): Asset } from "Steakdark">
}