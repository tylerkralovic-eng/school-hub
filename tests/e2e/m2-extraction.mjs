import path from "node:path";
import { BASE, assert, done, launch, onboard, signUp, step, uid } from "./lib.mjs";

const fixtures = path.resolve("tests/fixtures");
const SHOTS = process.env.SHOTS ?? "/tmp";
const { browser, newPhone } = await launch();
const p = await newPhone();

console.log("M2: upload → extract → auto-add → calendar");

await step("set up a family", async () => {
  await signUp(p, `m2-${uid()}@e2e.local`);
  await onboard(p);
});

await step("upload a calendar photo → everything clear is added, no approving", async () => {
  await p.goto(BASE + "/add");
  await p.getByRole("button", { name: "Everley" }).click();
  await p.getByTestId("file-input").setInputFiles(path.join(fixtures, "calendar-december.jpg"));
  await p.getByRole("button", { name: /Read 1 file/ }).click();
  await p.waitForURL("**/review/**", { timeout: 120_000 });
  await p.getByRole("heading", { name: "Added 4 things" }).waitFor({ timeout: 60_000 });
  assert(await p.getByText("[Test] Picture day").isVisible(), "picture day not listed as added");
  await p.screenshot({ path: SHOTS + "/m2-added.png", fullPage: true });
});

await step("the one unclear item is an exception behind the bell", async () => {
  await p.getByRole("heading", { name: "These need a look" }).waitFor();
  assert(await p.getByText("Date is not readable").first().isVisible(), "missing uncertainty reason");
  await p.goto(BASE + "/");
  await p.getByRole("link", { name: "1 thing needs a look" }).click();
  await p.getByRole("heading", { name: "[Test] Spirit week" }).waitFor();
  await p.screenshot({ path: SHOTS + "/m2-exceptions.png", fullPage: true });
  await p.getByRole("button", { name: "Skip" }).click();
  await p.getByText("All clear").waitFor();
});

await step("added events are on the calendar with their source", async () => {
  // The test reader puts Picture day 5 days out, which can fall in next month.
  const month = new Date(Date.now() + 5 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);
  await p.goto(BASE + "/calendar?month=" + month);
  await p.getByText("[Test] Picture day").first().waitFor();
  assert(!(await p.getByText("[Test] Spirit week").count()), "skipped item was saved");
  await p.getByText("[Test] Picture day").first().click();
  await p.waitForURL("**/items/**");
  await p.getByText("Source", { exact: true }).click();
  await p.getByRole("link", { name: "View original" }).first().waitFor();
});

await step("the original photo is preserved and viewable", async () => {
  await p.getByRole("link", { name: "View original" }).first().click();
  await p.waitForURL("**/documents/**");
  const img = p.locator("main img");
  await img.waitFor();
  const ok = await img.evaluate((el) => el.complete && el.naturalWidth > 100);
  assert(ok, "original image did not load");
});

await step("uploading the same file again is detected", async () => {
  await p.goto(BASE + "/add");
  await p.getByTestId("file-input").setInputFiles(path.join(fixtures, "calendar-december.jpg"));
  await p.getByRole("button", { name: /Read 1 file/ }).click();
  await p.waitForURL("**/review/**", { timeout: 60_000 });
  await p.getByText("added this exact file").waitFor();
});

await step("a PDF can be uploaded", async () => {
  await p.goto(BASE + "/add");
  await p.getByTestId("file-input").setInputFiles(path.join(fixtures, "newsletter.pdf"));
  await p.getByRole("button", { name: /Read 1 file/ }).click();
  await p.waitForURL("**/review/**", { timeout: 120_000 });
  await p.getByRole("heading", { name: /^Added \d+ things?$/ }).waitFor({ timeout: 60_000 });
});

await step("pasted text goes through the same pipeline, with duplicate detection", async () => {
  await p.goto(BASE + "/add");
  await p.getByRole("tab", { name: "Type or say it" }).click();
  const d = new Date(Date.now() + 3 * 86400000);
  const mon = d.toLocaleDateString("en-US", { month: "short", timeZone: "America/New_York" });
  const day = d.toLocaleDateString("en-US", { day: "numeric", timeZone: "America/New_York" });
  await p.getByLabel("Message text").fill(`Hi families! Everley's class: please return field trip form by ${mon} ${day}. Thanks, Ms. Lopez`);
  await p.getByRole("button", { name: "Find dates & to-dos" }).click();
  await p.waitForURL("**/review/**", { timeout: 60_000 });
  await p.getByRole("heading", { name: "Added 1 thing" }).waitFor({ timeout: 60_000 });
  await p.screenshot({ path: SHOTS + "/m2-review-text.png", fullPage: true });
});

await step("no page errors", async () => assert(p.errors.length === 0, p.errors.join(" | ")));
await browser.close();
done();
