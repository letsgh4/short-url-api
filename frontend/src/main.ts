import "./style.css";
import {
  ApiError,
  type User,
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
  type StoredLink,
  addToHistory,
  loadHistory,
  removeFromHistory,
  saveHistory,
  updateUrlInHistory,
} from "./storage";

function $<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Brak elementu #${id} w index.html`);
  return node as T;
}

const createForm = $<HTMLFormElement>("create-form");
const urlInput = $<HTMLInputElement>("url-input");
const createButton = $<HTMLButtonElement>("create-button");
const createError = $("create-error");
const createResult = $("create-result");
const historyList = $("history");
const historyEmpty = $("history-empty");
const refreshAll = $<HTMLButtonElement>("refresh-all");
const statsForm = $<HTMLFormElement>("stats-form");
const codeInput = $<HTMLInputElement>("code-input");
const statsError = $("stats-error");
const statsResult = $("stats-result");
const updateForm = $<HTMLFormElement>("update-form");
const updateCodeInput = $<HTMLInputElement>("update-code-input");
const updateUrlInput = $<HTMLInputElement>("update-url-input");
const updateButton = $<HTMLButtonElement>("update-button");
const updateError = $("update-error");
const updateResult = $("update-result");
const deleteForm = $<HTMLFormElement>("delete-form");
const deleteInput = $<HTMLInputElement>("delete-input");
const deleteButton = $<HTMLButtonElement>("delete-button");
const deleteError = $("delete-error");
const deleteResult = $("delete-result");

const authForm = $<HTMLFormElement>("auth-form");
const usernameInput = $<HTMLInputElement>("username-input");
const passwordInput = $<HTMLInputElement>("password-input");
const loginButton = $<HTMLButtonElement>("login-button");
const registerButton = $<HTMLButtonElement>("register-button");
const authError = $("auth-error");
const userBar = $("user-bar");
const userName = $("user-name");
const logoutButton = $<HTMLButtonElement>("logout-button");

let history = loadHistory();

function showError(node: HTMLElement, message: string): void {
  node.textContent = message;
  node.hidden = false;
}

function clear(node: HTMLElement): void {
  node.textContent = "";
  node.hidden = true;
}

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : "Coś poszło nie tak. Spróbuj ponownie.";
}

// textContent zamiast innerHTML: URL-e pochodzą od użytkownika, więc nie wolno ich wstawiać jako HTML.
function shortLink(shortUrl: string): HTMLAnchorElement {
  const full = absoluteShortUrl(shortUrl, window.location.origin);
  const a = document.createElement("a");
  a.href = full;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = full;
  return a;
}

async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Skopiowano";
  } catch {
    button.textContent = "Nie udało się";
  }
  setTimeout(() => {
    button.textContent = original;
  }, 1500);
}

function copyButton(shortUrl: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary small";
  button.textContent = "Kopiuj";
  button.addEventListener("click", () => {
    void copyText(absoluteShortUrl(shortUrl, window.location.origin), button);
  });
  return button;
}

function renderHistory(): void {
  historyList.replaceChildren(
    ...history.map((item) => {
      const li = document.createElement("li");

      const main = document.createElement("div");
      main.className = "history-main";
      const original = document.createElement("span");
      original.className = "muted truncate";
      original.title = item.url;
      original.textContent = item.url;
      main.append(shortLink(item.shortUrl), original);

      const clicks = document.createElement("span");
      clicks.className = "clicks";
      clicks.textContent = `${item.clicks} ${item.clicks === 1 ? "klik" : "kliki"}`;

      li.append(main, clicks, copyButton(item.shortUrl));
      return li;
    }),
  );
  historyEmpty.hidden = history.length > 0;
  refreshAll.disabled = history.length === 0;
}

function persist(): void {
  saveHistory(history);
  renderHistory();
}

function showUser(user: User | null): void {
  authForm.hidden = user !== null;
  userBar.hidden = user === null;
  updateForm.hidden = user === null;
  deleteForm.hidden = user === null;
  userName.textContent = user ? `Zalogowano jako ${user.username}` : "";
}

// Sesja mogła wygasnąć: wracamy do formularza logowania z komunikatem.
function handleExpired(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 401) return false;
  showUser(null);
  showError(authError, "Sesja wygasła. Zaloguj się ponownie.");
  return true;
}

async function authenticate(action: typeof login): Promise<void> {
  clear(authError);
  const username = usernameInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  if (!username || !password) {
    showError(authError, "Wpisz login i hasło.");
    return;
  }

  loginButton.disabled = registerButton.disabled = true;
  try {
    showUser(await action(username, password));
    passwordInput.value = "";
  } catch (err) {
    showError(authError, messageOf(err));
  } finally {
    loginButton.disabled = registerButton.disabled = false;
  }
}

authForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void authenticate(login);
});

registerButton.addEventListener("click", () => {
  void authenticate(register);
});

logoutButton.addEventListener("click", async () => {
  clear(authError);
  try {
    await logout();
    showUser(null);
  } catch (err) {
    showError(authError, messageOf(err));
    authForm.hidden = false;
  }
});

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clear(createError);
  clear(createResult);

  const value = urlInput.value.trim();
  if (!value) {
    showError(createError, "Wpisz adres do skrócenia.");
    return;
  }

  createButton.disabled = true;
  try {
    const link = await createLink(value);
    history = addToHistory(history, {
      code: link.code,
      url: link.url,
      shortUrl: link.short_url,
      clicks: 0,
    });
    persist();

    createResult.replaceChildren(shortLink(link.short_url), copyButton(link.short_url));
    createResult.hidden = false;
    urlInput.value = "";
  } catch (err) {
    showError(createError, messageOf(err));
  } finally {
    createButton.disabled = false;
  }
});

refreshAll.addEventListener("click", async () => {
  refreshAll.disabled = true;
  // allSettled: link, którego już nie ma w bazie (404), nie psuje odświeżania pozostałych
  const results = await Promise.allSettled(history.map((item) => getStats(item.code)));
  history = history.map((item, i): StoredLink => {
    const res = results[i];
    return res.status === "fulfilled" ? { ...item, clicks: res.value.clicks } : item;
  });
  persist();
});

statsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clear(statsError);
  clear(statsResult);

  const code = codeInput.value.trim().toLowerCase();
  if (!code) {
    showError(statsError, "Wpisz kod linku.");
    return;
  }

  try {
    const stats = await getStats(code);
    statsResult.textContent = `${stats.code} → ${stats.url} (kliknięć: ${stats.clicks})`;
    statsResult.hidden = false;
  } catch (err) {
    showError(statsError, messageOf(err));
  }
});

updateForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clear(updateError);
  clear(updateResult);

  const code = updateCodeInput.value.trim().toLowerCase();
  const url = updateUrlInput.value.trim();
  if (!code || !url) {
    showError(updateError, "Wpisz kod linku i nowy adres.");
    return;
  }

  updateButton.disabled = true;
  try {
    const link = await updateLink(code, url);
    history = updateUrlInHistory(history, code, link.url);
    persist();
    clear(statsResult);

    updateResult.textContent = `Zaktualizowano link ${link.code} → ${link.url}.`;
    updateResult.hidden = false;
    updateUrlInput.value = "";
  } catch (err) {
    if (!handleExpired(err)) showError(updateError, messageOf(err));
  } finally {
    updateButton.disabled = false;
  }
});

deleteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clear(deleteError);
  clear(deleteResult);

  const code = deleteInput.value.trim().toLowerCase();
  if (!code) {
    showError(deleteError, "Wpisz kod linku.");
    return;
  }
  // usunięcia nie da się cofnąć
  if (!window.confirm(`Usunąć link o kodzie „${code}”?`)) return;

  deleteButton.disabled = true;
  try {
    await deleteLink(code);
    history = removeFromHistory(history, code);
    persist();
    clear(createResult);
    clear(statsResult);

    deleteResult.textContent = `Usunięto link ${code}.`;
    deleteResult.hidden = false;
    deleteInput.value = "";
  } catch (err) {
    if (!handleExpired(err)) showError(deleteError, messageOf(err));
  } finally {
    deleteButton.disabled = false;
  }
});

renderHistory();
getMe()
  .then(showUser)
  .catch((err: unknown) => showError(authError, messageOf(err)));
