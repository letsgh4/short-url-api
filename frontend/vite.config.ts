import { defineConfig } from "vite";

// Adres API, na które dev serwer przekazuje żądania (domyślnie lokalny uvicorn / docker compose).
const target = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8000";

export default defineConfig({
  server: {
    // Proxy zamiast CORS: przeglądarka widzi jeden origin, a API nie wymaga zmian.
    proxy: {
      "/auth": target,
      "/links": target,
      "/r": target,
    },
  },
});
