import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 35000,
  webServer: { command: "node e2e/server.mjs", url: "http://127.0.0.1:3217/api/health" },
  use: {
    baseURL: "http://127.0.0.1:3217",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "phone", use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false } },
    { name: "tablet", use: { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true } }
  ]
})
