// Dev-only QA screenshots for GridMind. Requires the dev server running on :3000
// and Playwright's chromium installed. Usage: node scripts/screenshots.mjs [outDir]
// It finds the buttons by their visible (Spanish) text, like a user would. If a text changes
// in the app, change it here too: a step that fails makes the script exit with code 1.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.PREVIEW_URL || "http://localhost:3000/preview";
const OUT = process.argv[2] || "screenshots";
mkdirSync(OUT, { recursive: true });

const shots = [];
const failures = [];
async function shot(page, name) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path });
  shots.push(path);
  console.log("  ✓", path);
}

async function step(name, fn) {
  try {
    await fn();
  } catch (e) {
    failures.push(name);
    console.error("  ✗", name, "→", e.message.split("\n")[0]);
  }
}

const dialog = "[role=dialog]";

async function fresh(page) {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="grid-gallery"]');
  await page.waitForTimeout(400);
}

const run = async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
  page.setDefaultTimeout(10_000); // a text that is gone fails soon, not after 30 s
  const button = (name) => page.locator(dialog).getByRole("button", { name, exact: true });

  console.log("→ loading", BASE);
  await fresh(page);
  await shot(page, "01-grid-states");

  // ── Activity modal — task-based (empty → capture → reflect) ──
  await step("activity-task", async () => {
    await page.click('[data-testid="open-activity-task"]');
    await page.waitForSelector(dialog);
    await page.waitForTimeout(500);
    await shot(page, "02-activity-task-empty");
    await page.getByLabel("Nueva tarea", { exact: true }).fill("Flexiones");
    await button("Agregar tarea").click();
    // Checked, so that "Continuar" doesn't ask about pending tasks.
    await page.getByRole("checkbox", { name: "Flexiones", exact: true }).click();
    await page.waitForTimeout(300);
    await shot(page, "03-activity-task-capture");
    await button("Continuar").click();
    await page.getByText("¿Cómo te fue?").waitFor();
    await page.waitForTimeout(500); // phase fade
    await shot(page, "04-activity-task-reflect");
  });

  // ── Activity modal — session-based (prepare → running → reflect) ─
  await step("activity-session", async () => {
    await fresh(page);
    await page.click('[data-testid="open-activity-session"]');
    await page.waitForSelector(dialog);
    await page.waitForTimeout(500);
    await shot(page, "05-activity-session-prepare");
    await button("Iniciar cronómetro").click();
    await page.waitForTimeout(2500); // let the timer count
    await shot(page, "06-activity-session-running");
    await button("Continuar").click();
    await page.getByText("¿Cómo te fue?").waitFor();
    await page.waitForTimeout(500);
    await shot(page, "07-activity-session-reflect");
  });

  // ── Track tasks modal ────────────────────────────────────────
  await step("track-tasks", async () => {
    await fresh(page);
    await page.click('[data-testid="open-track-tasks"]');
    await page.waitForSelector(dialog);
    await page.waitForTimeout(600);
    await shot(page, "08-track-tasks");
  });

  // ── Day modal (calendar) ─────────────────────────────────────
  await step("day-modal", async () => {
    await fresh(page);
    await page.click('[data-testid="open-day"]');
    await page.waitForSelector(dialog);
    await page.waitForTimeout(600);
    await shot(page, "09-day-modal");
  });

  // ── Boss result — 3 tiers (fresh page each for clean state) ──
  for (const [tier, testid] of [
    ["victory", "open-boss-victory"],
    ["wounded", "open-boss-wounded"],
    ["defeat", "open-boss-defeat"],
  ]) {
    await step(`boss-${tier}`, async () => {
      await fresh(page);
      await page.click(`[data-testid="${testid}"]`);
      await page.waitForSelector(dialog);
      await page.waitForTimeout(1100); // entrance animation has delays up to ~0.55s
      await shot(page, `10-boss-${tier}`);
    });
  }

  await browser.close();
  console.log(`\nDone — ${shots.length} screenshots in ${OUT}/`);
  if (failures.length > 0) {
    console.error(`Failed: ${failures.join(", ")}`);
    process.exitCode = 1;
  }
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
