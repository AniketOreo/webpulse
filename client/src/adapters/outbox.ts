// Outbox: user writes are stored in IndexedDB and replayed when the network allows,
// so they survive outages and page reloads.
import { openDB } from 'idb';

export interface OutboxItem {
  clientId: string;
  title: string;
  severity: string;
  notes: string;
  createdAt: number;
  sensorLog: number[];
}

const dbPromise = openDB('webpulse', 1, {
  upgrade(db) {
    db.createObjectStore('outbox', { keyPath: 'clientId' });
  },
});

export const outbox = {
  async add(item: OutboxItem) {
    await (await dbPromise).put('outbox', item);
  },
  async all(): Promise<OutboxItem[]> {
    const items = (await (await dbPromise).getAll('outbox')) as OutboxItem[];
    return items.sort((a, b) => a.createdAt - b.createdAt);
  },
  async remove(id: string) {
    await (await dbPromise).delete('outbox', id);
  },
  async clear() {
    await (await dbPromise).clear('outbox');
  },
  async count() {
    return (await dbPromise).count('outbox');
  },
};
