export interface LinkOut {
  code: string;
  short_url: string;
  url: string;
}

export interface LinkStats {
  code: string;
  url: string;
  clicks: number;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// FastAPI zwraca {detail: "tekst"} dla HTTPException i {detail: [{msg, ...}]} dla błędów walidacji (422).
async function errorMessage(res: Response): Promise<string> {
  if (res.status === 422) return "Nieprawidłowy adres. Podaj pełny URL z http:// lub https://.";
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "detail" in body && typeof body.detail === "string") {
      return body.detail;
    }
  } catch {
    // odpowiedź bez JSON-a (np. błąd proxy), lecimy do komunikatu ogólnego
  }
  return `Błąd serwera (HTTP ${res.status})`;
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Nie można połączyć się z API. Czy serwer działa?");
  }
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  return res;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(path, init);
  return (await res.json()) as T;
}

export function createLink(url: string): Promise<LinkOut> {
  return request<LinkOut>("/links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

export function getStats(code: string): Promise<LinkStats> {
  return request<LinkStats>(`/links/${encodeURIComponent(code)}/stats`);
}

// 204 nie ma treści, więc nie parsujemy JSON-a.
export async function deleteLink(code: string): Promise<void> {
  await send(`/links/${encodeURIComponent(code)}`, { method: "DELETE" });
}

export function updateLink(code: string, url: string): Promise<LinkOut> {
  return request<LinkOut>(`/links/${encodeURIComponent(code)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

// API zwraca ścieżkę względną (/r/{code}), a użytkownik chce skopiować pełny adres.
export function absoluteShortUrl(shortUrl: string, origin: string): string {
  return new URL(shortUrl, origin).toString();
}
