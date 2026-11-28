export type RecordingDraft = {
  id: string;
  file: File;
  artist: string;
  title: string;
  cover: File | null;
  savedAt: number;
  releaseId?: string;
};

type StoredDraft = RecordingDraft & { owner: string };

async function withRecordingStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('vinyl-dj-recordings', 1);
    request.onupgradeneeded = () => {
      const drafts = request.result.createObjectStore('drafts', { keyPath: ['owner', 'id'] });
      drafts.createIndex('owner', 'owner');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('drafts', mode);
      const request = action(transaction.objectStore('drafts'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error ?? Error('Draft storage failed'));
    });
  } finally {
    db.close();
  }
}

export function saveRecordingDraft(owner: string, draft: RecordingDraft) {
  return withRecordingStore('readwrite', store => store.put({ ...draft, owner } satisfies StoredDraft));
}

export function getRecordingDraft(owner: string, id: string): Promise<StoredDraft | undefined> {
  return withRecordingStore('readonly', store => store.get([owner, id]));
}

export async function listRecordingDrafts(owner: string): Promise<StoredDraft[]> {
  const drafts = await withRecordingStore<StoredDraft[]>('readonly', store => store.index('owner').getAll(owner));
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}
