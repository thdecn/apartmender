// No private data is written here. Overlapping read/write transactions
// serialize every rating, even when only one tab can use Web Locks.
export function withRatingTransaction(save) {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('apartmender-recall-lock',1);
    request.onerror = request.onblocked = reject;
    request.onupgradeneeded = () => request.result.createObjectStore('lock');
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('lock','readwrite');
        tx.oncomplete = resolve;
        tx.onabort = reject;
        tx.objectStore('lock').get(0).onsuccess = save;
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}
