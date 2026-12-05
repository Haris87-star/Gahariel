import type { VoiceLocale } from '@gahariel/schemas';

const DB_NAME = 'nirmaan_voice_offline_v1';
const STORE_NAME = 'offline_voice_drafts';

export interface OfflineVoiceDraftRecord {
  id: string;
  locale: VoiceLocale;
  projectId?: string;
  transcriptText: string;
  createdAt: string;
  syncStatus: 'pending_sync' | 'sync_failed';
  audioBlob?: Blob;
  audioMimeType?: string;
}

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open offline voice store'));
  });
}

export async function saveOfflineVoiceDraft(record: OfflineVoiceDraftRecord): Promise<void> {
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save offline voice draft'));
  });
  db.close();
}

export async function listOfflineVoiceDrafts(): Promise<OfflineVoiceDraftRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openVoiceDb();
  const rows = await new Promise<OfflineVoiceDraftRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as OfflineVoiceDraftRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to read offline voice drafts'));
  });
  db.close();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removeOfflineVoiceDraft(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete offline voice draft'));
  });
  db.close();
}

export async function clearOfflineVoiceStore(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}
