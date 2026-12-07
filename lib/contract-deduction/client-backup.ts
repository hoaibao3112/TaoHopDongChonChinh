export interface LocalContractBackupEntry {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  savedAt: string;
  sourceNote: string;
  buffer: ArrayBuffer;
}

const DB_NAME = 'chonchinh_contract_deduction_db';
const DB_VERSION = 1;
const STORE_NAME = 'contract_backups';
const MAX_LOCAL_BACKUPS = 15;

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không mở được IndexedDB'));
  });
}

export async function saveLocalContractBackup(entry: {
  id?: string;
  fileName: string;
  sourceNote?: string;
  buffer: ArrayBuffer;
}): Promise<LocalContractBackupEntry[]> {
  try {
    const db = await openBackupDb();
    const record: LocalContractBackupEntry = {
      id: entry.id || `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      fileName: entry.fileName,
      fileSizeBytes: entry.buffer.byteLength,
      savedAt: new Date().toISOString(),
      sourceNote: entry.sourceNote || 'Lưu tự động trên trình duyệt',
      buffer: entry.buffer.slice(0),
    };

    const existing = await listLocalContractBackups();
    const duplicate = existing.find(
      (item) =>
        item.fileName === record.fileName &&
        item.fileSizeBytes === record.fileSizeBytes
    );

    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    if (duplicate) {
      store.put({ ...record, id: duplicate.id });
    } else {
      store.put(record);
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const refreshed = await listLocalContractBackups();
    if (refreshed.length > MAX_LOCAL_BACKUPS) {
      const toDelete = refreshed.slice(MAX_LOCAL_BACKUPS);
      const delTx = db.transaction(STORE_NAME, 'readwrite');
      const delStore = delTx.objectStore(STORE_NAME);
      for (const old of toDelete) {
        delStore.delete(old.id);
      }
    }
    return refreshed.slice(0, MAX_LOCAL_BACKUPS);
  } catch {
    return [];
  }
}

export async function listLocalContractBackups(): Promise<LocalContractBackupEntry[]> {
  try {
    const db = await openBackupDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    const rows = await new Promise<LocalContractBackupEntry[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as LocalContractBackupEntry[]) || []);
      req.onerror = () => reject(req.error);
    });
    return rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}
