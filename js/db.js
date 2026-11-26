(function (global) {
  "use strict";

  const DB_NAME = "shein_pedidos_db";
  const DB_VERSION = 1;
  const STORE_STATE = "app_state";
  const STATE_KEY = "main";
  const LS_FALLBACK_KEY = "shein_pedidos_fallback_v1";

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in global)) {
        reject(new Error("IndexedDB no disponible"));
        return;
      }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_STATE)) {
          db.createObjectStore(STORE_STATE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, "readonly");
      const store = tx.objectStore(STORE_STATE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, "readwrite");
      const store = tx.objectStore(STORE_STATE);
      const req = store.put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  function cloneSeedState() {
    const seed = global.SHEIN_SEED_DATA || { version: 1, orders: [] };
    const orders = JSON.parse(JSON.stringify(seed.orders || []));
    return {
      version: 1,
      activeOrderId: orders[0] ? orders[0].id : null,
      orders,
      settings: {
        storeName: "La Tiendita de Mima",
        storeLogo: "",
      },
      updatedAt: new Date().toISOString(),
    };
  }

  function normalizeState(raw) {
    const incoming = raw && raw.settings ? raw.settings : {};
    const storeName = (!incoming.storeName || incoming.storeName === "Pedidos SHEIN")
      ? "La Tiendita de Mima"
      : incoming.storeName;
    const settings = {
      storeName,
      storeLogo: incoming.storeLogo || "",
    };
    return {
      ...raw,
      settings,
    };
  }

  async function loadState() {
    try {
      const saved = await idbGet(STATE_KEY);
      if (saved && Array.isArray(saved.orders)) {
        return normalizeState(saved);
      }
    } catch (_err) {
      try {
        const raw = global.localStorage.getItem(LS_FALLBACK_KEY);
        if (raw) return normalizeState(JSON.parse(raw));
      } catch (_e2) {}
    }

    const initial = cloneSeedState();
    await saveState(initial);
    return initial;
  }

  async function saveState(state) {
    const payload = normalizeState({
      ...state,
      version: 1,
      updatedAt: new Date().toISOString(),
    });
    try {
      await idbSet(STATE_KEY, payload);
    } catch (_err) {
      try {
        global.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(payload));
      } catch (_e2) {}
    }
    return payload;
  }

  async function resetToSeed() {
    const fresh = cloneSeedState();
    await saveState(fresh);
    return fresh;
  }

  async function imagePathToDataUrl(url) {
    if (!url || url.startsWith("data:")) return url || "";
    try {
      const resp = await fetch(url);
      if (!resp.ok) return url;
      const blob = await resp.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result || url);
        reader.onerror = () => resolve(url);
        reader.readAsDataURL(blob);
      });
    } catch (_err) {
      return url;
    }
  }

  async function buildPortableBackup(state) {
    const cloned = JSON.parse(JSON.stringify(state));
    for (const order of cloned.orders || []) {
      for (const item of order.items || []) {
        if (item.image && !item.image.startsWith("data:")) {
          item.image = await imagePathToDataUrl(item.image);
        }
      }
    }
    cloned.exportedAt = new Date().toISOString();
    return cloned;
  }

  function compressImageFile(file, maxSize = 640, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxSize || h > maxSize) {
            if (w >= h) {
              h = Math.round((h * maxSize) / w);
              w = maxSize;
            } else {
              w = Math.round((w * maxSize) / h);
              h = maxSize;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.onerror = () => reject(new Error("No se pudo leer la imagen"));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error("Error leyendo archivo"));
      reader.readAsDataURL(file);
    });
  }

  global.SheinDB = {
    loadState,
    saveState,
    resetToSeed,
    buildPortableBackup,
    compressImageFile,
  };
})(window);
