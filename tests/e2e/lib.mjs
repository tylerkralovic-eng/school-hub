// Minimal e2e harness on the preinstalled Playwright (no extra dependency).
import { createRequire } from "node:module";
// Uses the machine's installed Playwright (CommonJS resolution honors NODE_PATH).
const { chromium, devices } = createRequire(import.meta.url)("playwright");

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
export const PASSWORD = "Testpassword123";
export const uid = () => Math.random().toString(36).slice(2, 8);

let failures = 0;
export async function step(name, fn) {
  try {
    await fn();
    console.log("  ✓", name);
  } catch (e) {
    failures++;
    console.log("  ✗", name, "\n    ", e.message.split("\n")[0]);
  }
}
export function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
export function done() {
  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
}

export async function launch() {
  const browser = await chromium.launch();
  const newPhone = async () => {
    const ctx = await browser.newContext({ ...devices["iPhone 13"] });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    return page;
  };
  return { browser, newPhone };
}

export async function signUp(page, email, next) {
  await page.goto(`${BASE}/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
}

export async function onboard(page, { family = "Test Family", me = "Tyler", kids = [["Everley", "2nd", "Maple Elementary"], ["Adler", "Pre-K", "Little Oaks Preschool"]] } = {}) {
  await page.waitForURL("**/onboarding");
  await page.goto(`${BASE}/onboarding/form`); // classic form (the conversation is tested in onboarding-chat.mjs)
  await page.getByLabel("Family name").fill(family);
  await page.getByLabel("Your first name").fill(me);
  for (let i = 0; i < kids.length; i++) {
    if (i > 0) await page.getByRole("button", { name: "Add another child" }).click();
    await page.getByLabel("First name", { exact: true }).nth(i).fill(kids[i][0]);
    await page.getByLabel("Grade", { exact: true }).nth(i).fill(kids[i][1]);
    await page.getByLabel("School", { exact: true }).nth(i).fill(kids[i][2]);
  }
  await page.getByRole("button", { name: "Create our School Hub" }).click();
  await page.waitForURL((u) => u.pathname === "/");
}

/** Dates relative to "now" in a family's time zone, so suites don't depend on the calendar. */
export function familyToday(tz = "America/New_York") {
  return new Date().toLocaleDateString("en-CA", { timeZone: tz }); // YYYY-MM-DD
}
/** Wed/Thu/Fri of the 2nd week of last month — always in the past, all in one month. */
export function lastMonthDays(tz = "America/New_York") {
  const [y, m] = familyToday(tz).split("-").map(Number);
  const first = new Date(Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 8));
  const wed = new Date(first.getTime() + ((3 - first.getUTCDay() + 7) % 7) * 86400000);
  const label = (d) => d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  const add = (n) => new Date(wed.getTime() + n * 86400000);
  return { month: `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}`, wed: label(wed), thu: label(add(1)), fri: label(add(2)) };
}
export const isSchoolDay = (tz = "America/New_York") => { const d = new Date(`${familyToday(tz)}T12:00:00Z`).getUTCDay(); return d > 0 && d < 6; };
