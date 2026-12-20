import { test, expect } from "@playwright/test"

let familyCookies: Awaited<ReturnType<import("@playwright/test").BrowserContext["cookies"]>>
test.beforeAll(async ({request})=>{
  const session=await request.post("/api/auth/session", {
    headers: { "X-BabyCare-Request": "1" },
    data: { password: "testing-123" }
  })
  expect(session.ok()).toBe(true)
  familyCookies=(await request.storageState()).cookies
})
test.beforeEach(async ({page})=>{
  await page.context().addCookies(familyCookies)
  const profile = await page.request.post("/api/babies", {
    headers: { "X-BabyCare-Request": "1" },
    data: { baby_name: "Lou", feeding_type: "bottle" }
  })
  expect(profile.ok()).toBe(true)
  const { active_baby_id } = await profile.json()
  await page.addInitScript((id) => localStorage.setItem("babycare-selected-baby", String(id)), active_baby_id)
  await page.goto("/")
  await expect(page.getByRole("tab", { name: "Famille" })).toBeVisible()
})

test("family entries, trends, PDF and trash", async ({ page }, info) => {
  const message = "Relais " + info.project.name
  const fit = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await fit()
  await page.getByRole("tab", { name: "Famille" }).click()
  await page.getByRole("button", { name: "Réglages", exact: true }).click()
  await page.getByLabel("Prénom du parent ou de la nounou").fill("Éloïse")
  await page.getByRole("button", { name: "Journal", exact: true }).click()
  await page.getByLabel("Message pour le relais").fill(message)
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click()
  await expect(page.getByText(message, { exact: true })).toBeVisible()
  await expect(page.getByText("Éloïse", { exact: true }).first()).toBeVisible()
  await fit()
  await page.getByRole("button", { name: "Tendances", exact: true }).click()
  await page.getByRole("button", { name: "30 j", exact: true }).click()
  await fit()
  const download = page.waitForEvent("download")
  await page.getByRole("link", { name: /Rapport pédiatre/ }).click()
  expect((await download).suggestedFilename()).toContain("30d.pdf")
  await page.getByRole("button", { name: "Journal", exact: true }).click()
  await page.getByText(message, { exact: true }).click()
  await page.getByRole("button", { name: "Supprimer", exact: true }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer", exact: true }).click()
  await expect(page.getByText(message, { exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Corbeille", exact: true }).click()
  await page.getByRole("button", { name: "Restaurer" }).first().click()
  await expect(page.getByRole("button", { name: "Restaurer" })).toHaveCount(0)
})

test("sleep, bottle presets and offline replay", async ({ page, context }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await button("Nuit").click()
  await button("Réveil").click()
  await expect(button("Réveil")).toHaveCount(0)
  await page.getByRole("tab", { name: "Famille" }).click()
  await button("Réglages").click()
  await page.getByLabel(/Appareil de confiance/).check()
  await page.getByRole("tab").first().click()
  await button("Biberon").click()
  await button("180 ml").click()
  await button("−15 min").click()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await button("Enregistrer").click()
  await expect(page.locator("summary").filter({ hasText: "en attente sur cet appareil" })).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: "Urine", exact: true }).click()
  await expect(page.getByText(/En attente sur cet appareil/)).toBeVisible()
  await context.setOffline(false)
  await expect(page.locator("summary").filter({ hasText: "en attente sur cet appareil" })).toHaveCount(0)
  await expect(page.getByTestId("feeding-info-card")).toContainText("180 ml")
  await expect(page.getByText("Urine", { exact: true }).first()).toBeVisible()
})

test("repeat volume, undo, new foods, teeth and inventory", async ({ page }) => {
  const id=await page.evaluate(()=>localStorage.getItem("babycare-selected-baby"))
  const seed=await page.request.post("/api/events",{headers:{"X-Baby-Id":id!,"X-BabyCare-Request":"1"},data:{type:"bottle",value_real:125}})
  expect(seed.ok()).toBe(true)
  await expect(page.getByTestId("feeding-info-card")).toContainText("125 ml")
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const bottle = button("Biberon")
  await bottle.scrollIntoViewIfNeeded()
  const box = await bottle.boundingBox()
  await page.mouse.move(box!.x + 20, box!.y + 20)
  await page.mouse.down()
  await expect(page.getByTestId("feeding-info-card")).toContainText("250 ml")
  await page.mouse.up()
  await button("Annuler").first().click()
  await expect(page.getByTestId("feeding-info-card")).not.toContainText("250 ml")
  await page.getByRole("tab", { name: "Famille" }).click()
  await button("Dent").click()
  await button("Dent 61").click()
  await button("Enregistrer").click()
  await expect(page.getByText("61", { exact: true })).toHaveCount(2)
  await button("Aliment").click()
  await page.getByLabel("Aliment proposé").fill("Purée")
  await page.getByLabel("Allergènes indiqués").fill("Lait")
  await button("Enregistrer").click()
  await expect(page.getByText("Purée · Lait")).toBeVisible()
  await button("Inventaire").click()
  await page.getByLabel("Nouveau total disponible").fill("850")
  await button("Enregistrer").click()
  await expect(page.getByText(/Reste estimé.*850/)).toBeVisible()
  await page.getByText("Lait (ml) · 850",{exact:true}).click()
  const editor=page.getByRole("dialog")
  await editor.getByRole("spinbutton").fill("925")
  await editor.getByRole("button",{name:"Enregistrer",exact:true}).click()
  await expect(page.getByText(/Reste estimé.*925/)).toBeVisible()
})

test("pair, configure and revoke a Mini", async ({page})=>{
  await page.getByRole("tab",{name:"Famille"}).click()
  await page.getByRole("button",{name:"Réglages",exact:true}).click()
  await page.getByLabel("Nom de l’appareil").fill("Table de nuit")
  await page.getByLabel("BabyCare Mini").check()
  await page.getByRole("button",{name:"Générer une clé"}).click()
  const token=await page.locator('input[readonly]').first().inputValue()
  expect(token).toMatch(/^bm_/)
  const headers={Authorization:"Bearer "+token}
  await page.getByText("Configurer le Mini").click()
  await page.getByLabel("Fluidité").selectOption("15")
  await page.getByLabel("Retourner l’écran").check()
  const saved=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith("/mini"))
  await page.getByRole("button",{name:"Envoyer les réglages"}).click()
  expect((await saved).ok()).toBe(true)
  const state=await page.request.get("/api/v1/mini",{headers})
  expect((await state.json()).settings).toMatchObject({fps:15,flip:true})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  page.once("dialog", dialog=>dialog.accept())
  await page.getByRole("button",{name:"Révoquer"}).click()
  await expect(page.getByText("Configurer le Mini")).toHaveCount(0)
  expect((await page.request.get("/api/v1/mini",{headers})).status()).toBe(401)
})

test("save, restore and delete an author filter", async ({ page }) => {
  const id = await page.evaluate(() => localStorage.getItem("babycare-selected-baby"))
  for (const [author, amount] of [["Louise", 120], ["Alex", 90]] as const) {
    const response = await page.request.post("/api/events", {
      headers: { "X-BabyCare-Request": "1", "X-Baby-Id": id!, "X-Caregiver": author },
      data: { type: "bottle", value_real: amount }
    })
    expect(response.ok()).toBe(true)
  }
  const history = page.getByRole("tab", { name: "Historique" })
  const author = page.getByRole("combobox", { name: "Auteur" })
  const milk = page.getByRole("region", { name: "Lait consommé sur la période" })
  const favorites = page.locator("summary").filter({ hasText: "Filtres favoris" })
  await history.click()
  await author.selectOption({ label: "Louise (1)" })
  await expect(milk).toContainText("120 ml")
  await expect(page.getByRole("link", { name: "Exporter Excel" })).toHaveAttribute("href", /caregiver=Louise/)
  await favorites.click()
  await page.getByLabel("Nom du favori").fill("Relais")
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click()
  await page.getByRole("button", { name: "Réinitialiser", exact: true }).click()
  await expect(milk).toContainText("210 ml")
  await page.reload()
  await history.click()
  await favorites.click()
  await page.getByRole("button", { name: "Relais", exact: true }).click()
  await expect(milk).toContainText("120 ml")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "Supprimer le favori Relais" }).click()
  await expect(favorites).toContainText("(0)")
})

test("preview filtered daily summary, copy manually and share only on request", async ({ page }) => {
  const id = await page.evaluate(() => localStorage.getItem("babycare-selected-baby"))
  for (const [author, amount] of [["Sam", 150], ["Louise", 120]] as const) {
    const response = await page.request.post("/api/events", {
      headers: { "X-BabyCare-Request": "1", "X-Baby-Id": id!, "X-Caregiver": author },
      data: { type: "bottle", value_real: amount, notes: "private detail" }
    })
    expect(response.ok()).toBe(true)
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {value: undefined})
    Object.defineProperty(navigator, "share", {value: async ({text}: ShareData) => {
      document.body.dataset.shared = text
    }})
  })
  await page.getByRole("tab", { name: "Historique" }).click()
  await page.getByRole("combobox", { name: "Auteur" }).selectOption({ label: "Sam (1)" })
  await expect(page.getByRole("region", { name: "Lait consommé sur la période" })).toContainText("150 ml")
  await page.locator("summary").filter({ hasText: "Bilan quotidien" }).click()
  const preview = page.getByLabel("Aperçu du bilan")
  const text = await preview.inputValue()
  expect(text).toContain("150 ml")
  expect(text).not.toMatch(/Sam|Louise|private detail|120 ml/)
  await page.getByRole("button", { name: "Copier le bilan" }).click()
  expect(await preview.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBe(text.length)
  expect(await page.locator("body").getAttribute("data-shared")).toBeNull()
  await page.getByRole("button", { name: "Partager", exact: true }).click()
  await expect(page.locator("body")).toHaveAttribute("data-shared", text)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("offline reload keeps a conflicting tooth separate from measurements and local timers", async ({
  page,
  context
}) => {
  const id = await page.evaluate(() => localStorage.getItem("babycare-selected-baby"))
  const headers = { "X-BabyCare-Request": "1", "X-Baby-Id": id! }
  expect(
    (await page.request.post("/api/events", { headers, data: { type: "tooth", value_text: "51" } })).ok()
  ).toBe(true)
  await page.getByRole("tab", { name: "Famille" }).click()
  await page.getByRole("button", { name: "Réglages", exact: true }).click()
  await page.getByLabel(/Appareil de confiance/).check()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.reload()
  await page.getByText("Toutes les saisies", { exact: true }).click()
  const select = page.getByLabel("Type de saisie")
  const submit = page.getByRole("button", { name: "Enregistrer hors ligne" })
  await select.selectOption("tooth")
  await page.locator('input[name="text"]').fill("51")
  await submit.click()
  await expect(page.getByText(/En attente sur cet appareil/)).toBeVisible()
  await select.selectOption("temperature")
  await page.locator('input[name="amount"]').fill("37.2")
  await submit.click()
  await expect(page.locator('input[name="amount"]')).toHaveValue("")
  await select.selectOption("breast_left")
  await page.getByLabel("Démarrer un chrono local").check()
  await submit.click()
  await page.getByRole("button", { name: "Arrêter le chrono local" }).click()
  await expect(page.getByRole("button", { name: "Arrêter le chrono local" })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await context.setOffline(false)
  await expect(page.getByText(/Doublon possible/)).toBeVisible()
  const list = async () => await (await page.request.get("/api/events", { headers })).json()
  await expect.poll(async () => (await list()).total).toBe(3)
  expect((await list()).events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: "temperature", value_real: 37.2 }),
      expect.objectContaining({ type: "breast_left", status: "completed" })
    ])
  )
  page.once("dialog", (dialog) => dialog.accept())
  await page.getByRole("button", { name: "Retirer", exact: true }).click()
  await expect(page.getByText(/Doublon possible/)).toHaveCount(0)
})

test("stop a server timer after an offline reload and compare weeks", async ({ page, context }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const id = await page.evaluate(() => localStorage.getItem("babycare-selected-baby"))
  const headers = { "X-BabyCare-Request": "1", "X-Baby-Id": id! }
  await page.getByRole("tab", { name: "Famille" }).click()
  await button("Réglages").click()
  await page.getByLabel(/Appareil de confiance/).check()
  await page.getByRole("tab").first().click()
  await button("Nuit").click()
  await expect(button("Réveil")).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.reload()
  const stop = page.getByRole("button", { name: /Arrêter le chrono en cours/ })
  await stop.click()
  await expect(stop).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.getByRole("tab", { name: "Famille" })).toBeVisible()
  await expect
    .poll(async () => (await (await page.request.get("/api/events", { headers })).json()).events[0].status)
    .toBe("completed")
  await page.getByRole("tab", { name: "Famille" }).click()
  await button("Tendances").click()
  await button("Semaine").click()
  await expect(button("Semaine")).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("Médiane (ml)")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("plan a vaccine, review a treatment and reopen a medical reminder", async ({ page }) => {
  await page.getByRole("tab", { name: "Croissance" }).click()
  const calendar = page.getByRole("region", { name: "Calendrier médical" })
  const button = (name: string) => calendar.getByRole("button", { name, exact: true })
  await button("Afficher le calendrier").click()
  await button("Mois suivant").click()
  await button("Mois précédent").click()
  for (const [kind, title, detail] of [
    ["appointment", "Consultation", "Lieu ou praticien"],
    ["vaccine", "Vaccin A", "Dose ou numéro de lot"],
    ["treatment", "Contrôle", "Consignes de l’ordonnance"]
  ]) {
    await button("Ajouter au calendrier").click()
    await calendar.getByRole("combobox", { name: "Catégorie", exact: true }).selectOption(kind)
    await calendar.getByLabel("Intitulé").fill(title)
    await calendar.getByLabel(detail).fill("Test " + kind)
    await calendar.getByLabel("Date et heure").fill("2028-02-29T10:15")
    await button("Enregistrer le rappel").click()
    await expect(calendar.getByRole("article").filter({ hasText: title })).toBeVisible()
  }
  await calendar.getByRole("combobox", { name: "Toutes les catégories" }).selectOption("vaccine")
  await expect(calendar.getByRole("article")).toHaveCount(1)
  await expect(calendar.getByText("Test vaccine")).toBeVisible()
  await button("Clôturer le rappel").click()
  await expect(calendar.getByText(/Clôturé/)).toBeVisible()
  await button("Rouvrir").click()
  await expect(button("Clôturer le rappel")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await button("Aujourd’hui").click()
  await calendar.getByRole("button", { name: /Prochain rappel/ }).click()
  await expect(calendar.getByText("Test vaccine")).toBeVisible()
  await button("Ajouter au calendrier").click()
  await calendar.getByLabel("Intitulé").fill("Vaccin B")
  await calendar.getByLabel("Date et heure").fill("2024-02-29T11:00")
  await calendar.getByLabel("Vaccination effectuée").check()
  await button("Enregistrer la vaccination").click()
  const given = calendar.getByRole("article").filter({ hasText: "Vaccin B" })
  await expect(given).toContainText("Vaccination effectuée")
  await expect(given.getByRole("button", { name: "Rouvrir" })).toHaveCount(0)
})

test("display profiles stay local while shortcuts sync between devices", async ({page,browser})=>{
  const id=await page.evaluate(()=>localStorage.getItem("babycare-selected-baby")!)
  const openSettings=async(p:typeof page)=>{
    await p.getByRole("tab",{name:"Famille"}).click()
    await p.getByRole("button",{name:"Réglages",exact:true}).click()
  }
  await openSettings(page)
  await page.getByRole("combobox",{name:"Profil d’affichage"}).selectOption("compact")
  await expect(page.locator("html")).toHaveAttribute("data-display","compact")
  await page.getByRole("combobox",{name:"Raccourcis visibles"}).selectOption("2")
  await page.getByRole("button",{name:"Mode nuit · 1 h"}).click()
  await expect(page.locator("html")).toHaveClass(/night-mode/)
  await page.getByRole("button",{name:"Retour au planning"}).click()
  await page.getByLabel("Synchroniser mes préférences").check()
  await expect(page.getByText("Synchronisé",{exact:true})).toBeVisible()
  const other=await browser.newContext({baseURL:"http://127.0.0.1:3217",locale:"fr-FR"})
  try{
    await other.addCookies(familyCookies)
    const second=await other.newPage()
    await second.addInitScript(value=>localStorage.setItem("babycare-selected-baby",value),id)
    await second.goto("/")
    await openSettings(second)
    await second.getByRole("combobox",{name:"Profil d’affichage"}).selectOption("wall")
    await second.getByLabel("Synchroniser mes préférences").check()
    await second.getByRole("button",{name:"Utiliser le serveur"}).click()
    await expect(second.getByRole("combobox",{name:"Raccourcis visibles"})).toHaveValue("2")
    await expect(second.locator("html")).toHaveAttribute("data-display","wall")
    await second.reload()
    await expect(second.locator(".shortcut-grid").first().locator("[data-tile-id]")).toHaveCount(2)
    await expect(second.locator("html")).toHaveAttribute("data-display","wall")
  }finally{await other.close()}
})

test("parent sign-in, interactive chart and notification preferences",async({page,browser},info)=>{
  const parent="Louise-"+info.project.name
  const secret="testing-parent-123"
  await page.getByRole("tab",{name:"Famille"}).click()
  await page.getByRole("button",{name:"Réglages",exact:true}).click()
  await page.getByLabel("Identifiant du parent").fill(parent)
  await page.getByLabel("Mot de passe personnel").fill(secret)
  await page.getByRole("button",{name:"Ajouter le parent"}).click()
  await expect(page.getByText(parent,{exact:true})).toBeVisible()
  const other=await browser.newContext({locale:"fr-FR",baseURL:"http://127.0.0.1:3217",viewport:page.viewportSize()!})
  try{
    const child=await other.newPage()
    await child.goto("/")
    await child.getByLabel(/Identifiant du parent/).fill(parent)
    await child.getByLabel("Mot de passe",{exact:true}).fill(secret)
    await child.getByRole("button",{name:"Se connecter"}).click()
    await child.getByRole("tab",{name:"Famille"}).click()
    await child.getByRole("button",{name:"Tendances",exact:true}).click()
    await child.getByRole("button",{name:"90 j"}).click()
    await child.getByLabel("Indicateur").selectOption("sleep")
    const slider=child.getByRole("slider",{name:"Jour du graphique"})
    await slider.press("ArrowLeft")
    await expect(slider).toHaveValue("88")
    await expect(child.getByRole("button",{name:"Jour suivant"})).toBeEnabled()
    await child.getByRole("button",{name:/Notifications \(/}).click()
    await child.getByText("Filtres sur cet appareil").click()
    await child.getByLabel("Plage silencieuse").check()
    await expect(child.getByLabel("Début",{exact:true})).toBeVisible()
    await expect(child.getByText("Notifications externes")).toHaveCount(0)
    await child.keyboard.press("Escape")
    await child.getByRole("button",{name:"Réglages",exact:true}).click()
    await expect(child.getByText("Compte connecté · "+parent)).toBeVisible()
    await expect(child.getByText("Appareils associés")).toHaveCount(0)
    await expect(child.getByRole("button",{name:"Ajouter le parent"})).toHaveCount(0)
    page.once("dialog", dialog=>dialog.accept())
    await page.getByRole("button",{name:"Retirer",exact:true}).first().click()
    await expect(page.getByText(parent,{exact:true})).toHaveCount(0)
    await child.reload()
    await expect(child.getByRole("button",{name:"Se connecter"})).toBeVisible()
  } finally {await other.close()}
})
