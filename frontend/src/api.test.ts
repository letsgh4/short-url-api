import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  absoluteShortUrl,
  createLink,
  deleteLink,
  getMe,
  getStats,
  login,
  logout,
  register,
  updateLink,
} from "./api";
import {
  MAX_ITEMS,
  type StoredLink,
  addToHistory,
  loadHistory,
  removeFromHistory,
  saveHistory,
  updateUrlInHistory,
} from "./storage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

const link = (code: string): StoredLink => ({
  code,
  url: `https://example.com/${code}`,
  shortUrl: `/r/${code}`,
  clicks: 0,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("createLink wysyła JSON i zwraca odpowiedź", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ code: "ab12", short_url: "/r/ab12", url: "https://example.com/" }, 201),
      );
    vi.stubGlobal("fetch", fetchMock);

    const out = await createLink("https://example.com");

    expect(out.code).toBe("ab12");
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe("/links");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ url: "https://example.com" });
  });

  it("tłumaczy 422 na czytelny komunikat", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: [{ msg: "x" }] }, 422)));

    await expect(createLink("nie-url")).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("Nieprawidłowy adres"),
    });
  });

  it("używa detail z HTTPException (404)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ detail: "Nie ma takiego kodu" }, 404)),
    );

    await expect(getStats("zzzz")).rejects.toMatchObject({
      status: 404,
      message: "Nie ma takiego kodu",
    });
  });

  it("zwraca ogólny błąd, gdy odpowiedź nie jest JSON-em", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Bad Gateway", { status: 502 })));

    await expect(getStats("ab12")).rejects.toMatchObject({
      status: 502,
      message: "Błąd serwera (HTTP 502)",
    });
  });

  it("zgłasza ApiError, gdy sieć nie działa", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    const err = await getStats("ab12").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0 });
  });

  it("koduje kod w ścieżce statystyk", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ code: "a/b", url: "u", clicks: 1 }));
    vi.stubGlobal("fetch", fetchMock);

    await getStats("a/b");

    expect(fetchMock.mock.calls[0][0]).toBe("/links/a%2Fb/stats");
  });

  it("deleteLink wysyła DELETE i przyjmuje 204 bez treści", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(deleteLink("a/b")).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith("/links/a%2Fb", { method: "DELETE" });
  });

  it("deleteLink zgłasza 404 z detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ detail: "Nie ma takiego kodu" }, 404)),
    );

    await expect(deleteLink("zzzz")).rejects.toMatchObject({
      status: 404,
      message: "Nie ma takiego kodu",
    });
  });

  it("updateLink wysyła PUT i zwraca odpowiedź", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ code: "ab12", short_url: "/r/ab12", url: "https://example.com/nowy" }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const out = await updateLink("ab12", "https://example.com/nowy");

    expect(out.url).toBe("https://example.com/nowy");
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe("/links/ab12");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ url: "https://example.com/nowy" });
  });

  it("updateLink zgłasza 404 z detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ detail: "Nie ma takiego kodu" }, 404)),
    );

    await expect(updateLink("zzzz", "https://example.com")).rejects.toMatchObject({
      status: 404,
      message: "Nie ma takiego kodu",
    });
  });

  it("absoluteShortUrl dokleja origin", () => {
    expect(absoluteShortUrl("/r/ab12", "http://localhost:5173")).toBe("http://localhost:5173/r/ab12");
  });
});

describe("auth", () => {
  const user = { id: 1, username: "ala" };

  it.each([
    ["/auth/login", login],
    ["/auth/register", register],
  ])("wysyła dane logowania na %s", async (path, action) => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(user));
    vi.stubGlobal("fetch", fetchMock);

    await expect(action("ala", "tajne-haslo")).resolves.toEqual(user);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(path);
    expect(JSON.parse(init.body)).toEqual({ username: "ala", password: "tajne-haslo" });
  });

  it("422 przy logowaniu opisuje wymagania, a nie adres URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: [] }, 422)));

    await expect(register("a", "b")).rejects.toThrow("co najmniej 8 znaków");
  });

  it("logout wysyła POST", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await logout();

    expect(fetchMock).toHaveBeenCalledWith("/auth/logout", { method: "POST" });
  });

  it("getMe zwraca null dla 401, a inne błędy zgłasza", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ detail: "Zaloguj się" }, 401))
        .mockResolvedValueOnce(jsonResponse({}, 500)),
    );

    await expect(getMe()).resolves.toBeNull();
    await expect(getMe()).rejects.toMatchObject({ status: 500 });
  });
});

describe("storage", () => {
  it("zapisuje i odczytuje historię", () => {
    const storage = memoryStorage();
    saveHistory([link("aaaa")], storage);

    expect(loadHistory(storage)).toEqual([link("aaaa")]);
  });

  it("ignoruje uszkodzony JSON i wpisy o złym kształcie", () => {
    expect(loadHistory(memoryStorage({ "short-url:history": "{nie json" }))).toEqual([]);
    expect(
      loadHistory(memoryStorage({ "short-url:history": JSON.stringify([link("aaaa"), { code: 1 }]) })),
    ).toEqual([link("aaaa")]);
  });

  it("addToHistory stawia nowy na górze i usuwa duplikat kodu", () => {
    const items = addToHistory([link("aaaa"), link("bbbb")], link("bbbb"));

    expect(items.map((i) => i.code)).toEqual(["bbbb", "aaaa"]);
  });

  it("removeFromHistory usuwa tylko wskazany kod", () => {
    const items = removeFromHistory([link("aaaa"), link("bbbb")], "aaaa");

    expect(items.map((i) => i.code)).toEqual(["bbbb"]);
  });

  it("updateUrlInHistory podmienia url tylko wskazanego kodu", () => {
    const items = updateUrlInHistory(
      [link("aaaa"), link("bbbb")],
      "aaaa",
      "https://example.com/nowy",
    );

    expect(items).toEqual([
      { ...link("aaaa"), url: "https://example.com/nowy" },
      link("bbbb"),
    ]);
  });

  it("addToHistory ogranicza długość historii", () => {
    let items: StoredLink[] = [];
    for (let i = 0; i < MAX_ITEMS + 5; i++) items = addToHistory(items, link(`c${i}`));

    expect(items).toHaveLength(MAX_ITEMS);
    expect(items[0].code).toBe(`c${MAX_ITEMS + 4}`);
  });
});
