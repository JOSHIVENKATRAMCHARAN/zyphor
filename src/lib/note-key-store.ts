const DATABASE_NAME = "zyphor-device-keys";
const STORE_NAME = "keys";
const DATABASE_VERSION = 1;

function openKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the device key store."));
  });
}

async function storeKey(id: string, key: CryptoKey): Promise<void> {
  const database = await openKeyDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({ id, key });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save the key on this device."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Saving the key was cancelled."));
  }).finally(() => database.close());
}

async function loadKey(id: string): Promise<CryptoKey | null> {
  const database = await openKeyDatabase();
  return new Promise<CryptoKey | null>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve((request.result?.key as CryptoKey | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read the key from this device."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error("Could not read the key from this device.")); };
  });
}

export function storeNoteKey(noteId: string, key: CryptoKey): Promise<void> {
  return storeKey(`note:${noteId}`, key);
}

export function loadNoteKey(noteId: string): Promise<CryptoKey | null> {
  return loadKey(`note:${noteId}`);
}

export function storeIdentityPrivateKey(userId: string, key: CryptoKey): Promise<void> {
  return storeKey(`chat-identity:${userId}`, key);
}

export function loadIdentityPrivateKey(userId: string): Promise<CryptoKey | null> {
  return loadKey(`chat-identity:${userId}`);
}
