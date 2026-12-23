import { openDB } from 'idb'
import { newDevice, newKey } from './crypto'

const db = openDB('foldmark-v1', 1, {
  upgrade(d) {
    for (const name of ['keys', 'log', 'prefs', 'history']) d.createObjectStore(name)
  },
})
export async function getOrCreate<T>(id: string, factory: () => Promise<T>): Promise<T> {
  const d = await db
  const current = await d.get('keys', id)
  if (current) return current
  const value = await factory()
  const tx = d.transaction('keys', 'readwrite')
  const existing = await tx.store.get(id)
  if (!existing) await tx.store.put(value, id)
  await tx.done
  return existing ?? value
}
export const localKey = () => getOrCreate('local', () => newKey(false))
export const device = () => getOrCreate('device', newDevice)
export const pref = async (k: string) => (await db).get('prefs', k)
export const setPref = async (k: string, v: unknown) => (await db).put('prefs', v, k)
export interface RecordData {
  id: string
  data: string
  pending: boolean
}
export async function records(scope: string, store = 'log'): Promise<RecordData[]> {
  return (await db).getAll(store, IDBKeyRange.bound(scope + '/', scope + '/\uffff'))
}
export async function save(scope: string, r: RecordData, store = 'log') {
  await (await db).put(store, r, scope + '/' + r.id)
}
// Remove only entries covered by this checkpoint. Other tabs may be writing.
export async function replace(scope: string, ids: string[], next?: RecordData, store = 'log') {
  const tx = (await db).transaction(store, 'readwrite')
  for (const id of ids) void tx.store.delete(scope + '/' + id)
  if (next) void tx.store.put(next, scope + '/' + next.id)
  await tx.done
}
