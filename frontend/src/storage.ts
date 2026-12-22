// API nie ma endpointu z listą linków, więc ostatnio skrócone trzymamy w przeglądarce.

export interface StoredLink {
  code: string;
  url: string;
  shortUrl: string;
  clicks: number;
}

const KEY = "short-url:history";
export const MAX_ITEMS = 20;

function isStoredLink(value: unknown): value is StoredLink {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.code === "string" &&
    typeof v.url === "string" &&
    typeof v.shortUrl === "string" &&
    typeof v.clicks === "number"
  );
}

export function loadHistory(storage: Storage = localStorage): StoredLink[] {
  try {
    const raw = storage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isStoredLink) : [];
  } catch {
    return []; // uszkodzony JSON albo zablokowany storage: zaczynamy od pustej historii
  }
}

export function saveHistory(items: StoredLink[], storage: Storage = localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // brak miejsca albo tryb prywatny: historia po prostu nie przetrwa przeładowania
  }
}

// Najnowszy na górze; ten sam kod nie występuje dwa razy.
export function addToHistory(items: StoredLink[], item: StoredLink): StoredLink[] {
  return [item, ...items.filter((i) => i.code !== item.code)].slice(0, MAX_ITEMS);
}

export function removeFromHistory(items: StoredLink[], code: string): StoredLink[] {
  return items.filter((i) => i.code !== code);
}

export function updateUrlInHistory(items: StoredLink[], code: string, url: string): StoredLink[] {
  return items.map((i) => (i.code === code ? { ...i, url } : i));
}
