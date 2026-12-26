import { defineConfig, devices } from "@playwright/test";

const PORTA = 4173;

export default defineConfig({
  testDir: "testes/navegador",
  forbidOnly: Boolean(process.env["CI"]),
  reporter: "line",
  use: { baseURL: `http://localhost:${PORTA}` },
  projects: [
    { name: "computador", use: { ...devices["Desktop Chrome"] } },
    { name: "celular", use: { ...devices["Pixel 7"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    // O mesmo motor do Safari, sem o resto do navegador.
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    // Testa o site pronto, com as regras de segurança ligadas.
    command: `npx vite build && npx vite preview --port ${PORTA} --strictPort`,
    port: PORTA,
    reuseExistingServer: !process.env["CI"],
  },
});
