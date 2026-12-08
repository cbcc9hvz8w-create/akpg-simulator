const storeName = 'sessions';
let connection;

function openStorage() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('apkg-exam-practice', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

function legacyState(key) {
  const data = localStorage.getItem(key);
  return data === null ? null : JSON.parse(data);
}

async function accessSession(key, change) {
  const database = await openStorage();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, change ? 'readwrite' : 'readonly');
    const store = transaction.objectStore(storeName);
    const read = store.get(key);
    let result;
    let failure;
    let written = false;
    read.onsuccess = () => {
      try {
        const previous = read.result ?? legacyState(key);
        result = change ? change(previous) : previous;
        if (change && result !== null && result !== read.result) {
          store.put(result, key);
          written = true;
        }
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.onabort = () => reject(failure ?? transaction.error);
    transaction.oncomplete = () => {
      if (written) {
        try {
          localStorage.setItem(key, JSON.stringify(result));
        } catch {
          // Older builds can resume from the copy when it fits; IndexedDB owns current progress.
        }
      }
      resolve(result);
    };
  });
}

export function loadPracticeSession(key) {
  return accessSession(key);
}

export function updatePracticeSession(key, change) {
  return accessSession(key, change);
}
