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
async function errorMessage(res: Response, path: string): Promise<string> {
  if (res.status === 422) {
    return path.startsWith("/auth/")
      ? "Login: 3–32 znaki (a–z, 0–9, _ . -). Hasło: co najmniej 8 znaków."
      : "Nieprawidłowy adres. Podaj pełny URL z http:// lub https://.";
  }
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
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res, path));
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

export interface User {
  id: number;
  username: string;
}

function sendCredentials(path: string, username: string, password: string): Promise<User> {
  return request<User>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
}

export function register(username: string, password: string): Promise<User> {
  return sendCredentials("/auth/register", username, password);
}

export function login(username: string, password: string): Promise<User> {
  return sendCredentials("/auth/login", username, password);
}

export async function logout(): Promise<void> {
  await send("/auth/logout", { method: "POST" });
}

// 401 to zwykły stan „niezalogowany”, nie błąd.
export async function getMe(): Promise<User | null> {
  try {
    return await request<User>("/auth/me");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

// API zwraca ścieżkę względną (/r/{code}), a użytkownik chce skopiować pełny adres.
export function absoluteShortUrl(shortUrl: string, origin: string): string {
  return new URL(shortUrl, origin).toString();
}
