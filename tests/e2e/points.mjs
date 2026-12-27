import { BASE, assert, done, lastMonthDays, launch, onboard, signUp, step, uid } from "./lib.mjs";

const LM = lastMonthDays();

const SHOTS = process.env.SHOTS ?? "/tmp";
const { browser, newPhone } = await launch();
const p = await newPhone();
console.log("Points tracking");

await step("family set up; Family tab leads to points", async () => {
  await signUp(p, `pts-${uid()}@e2e.local`);
  await onboard(p, { family: "Points Family", kids: [["Everley", "2nd", "Frey Elementary"], ["Adler", "Pre-K", "Sunbrook"]] });
  await p.getByRole("link", { name: "Family", exact: true }).first().click();
  await p.getByRole("link", { name: "Points & prizes" }).click();
  await p.getByRole("link", { name: "Set it up" }).click();
  await p.waitForURL("**/points/setup");
});

await step("describe both systems in plain words → understood per child", async () => {
  await p.getByRole("button", { name: "Type instead" }).click(); // the mic is the default; tests type
  await p.getByLabel("Your answer").fill(
    "Everley's school tracks stars each day. Normal day is white star, yellow is had to be talked to a few times, red is bad, purple is superb day. Adler's tracks skittles. They leave school with 3 skittles as a treat unless they get in trouble. 3 is best, 0 is really bad.",
  );
  await p.getByRole("button", { name: "Done" }).click();
  await p.getByRole("heading", { name: /Everley · Star chart/ }).waitFor({ timeout: 60000 });
  assert(await p.getByRole("heading", { name: /Adler · Skittles/ }).isVisible(), "Adler's system missing");
  // No points were given → balanced family rubric, explained, like-for-like across kids
  await p.getByText("I balanced the points").waitFor();
  const v = async (l) => p.getByLabel(l).inputValue();
  assert([await v("Points for Purple"), await v("Points for White"), await v("Points for Yellow"), await v("Points for Red")].join() === "3,1,0,-2", "star rubric wrong");
  assert([await v("Points for 3 Skittles"), await v("Points for 2 Skittles"), await v("Points for 1 Skittles"), await v("Points for 0 Skittles")].join() === "1,1,0,-2", "Skittles rubric wrong");
  await p.getByLabel("Check-in time for Everley").fill("14:30");
  await p.getByLabel("Check-in time for Adler").fill("14:50");
  await p.screenshot({ path: SHOTS + "/points-setup.png", fullPage: true });
  await p.getByRole("button", { name: "Looks right — start tracking" }).click();
  await p.waitForURL("**/points?setup=done");
});

await step("fill in past days by tapping the month grid", async () => {
  await p.goto(BASE + `/points?month=${LM.month}`);
  const ev = p.locator("section", { has: p.getByRole("heading", { name: "Everley" }) });
  await ev.getByRole("button", { name: new RegExp(`${LM.fri}: not logged`) }).click();
  await ev.getByRole("button", { name: "White" }).last().click();
  await ev.getByText("Saved · White · +1 points").waitFor();
  await ev.getByRole("button", { name: new RegExp(`${LM.thu}: not logged`) }).click();
  await ev.getByRole("button", { name: "Purple" }).last().click();
  await ev.getByText(/Saved · Purple/).waitFor();
  assert(await ev.getByRole("button", { name: new RegExp(`${LM.fri}: White`) }).isVisible(), "grid didn't update");
  const ad = p.locator("section", { has: p.getByRole("heading", { name: "Adler" }) });
  await ad.getByRole("button", { name: new RegExp(`${LM.fri}: not logged`) }).click();
  await ad.getByRole("button", { name: "3", exact: true }).last().click();
  await ad.getByText("Saved · 3 · +1 points").waitFor();
});

await step("add a weekly prize", async () => {
  const ev = p.locator("section", { has: p.getByRole("heading", { name: "Everley" }) });
  await ev.getByText("Add a prize").click();
  await ev.getByLabel("Prize").fill("Pick Friday's movie");
  await ev.getByLabel("Points needed").fill("4");
  await ev.getByRole("button", { name: "Add prize" }).click();
  await p.getByText("This week: Pick Friday's movie").waitFor();
  await p.screenshot({ path: SHOTS + "/points-page.png", fullPage: true });
});

await step("rough days take points away", async () => {
  await p.goto(BASE + `/points?month=${LM.month}`);
  const ev = p.locator("section", { has: p.getByRole("heading", { name: "Everley" }) });
  await ev.getByRole("button", { name: new RegExp(`${LM.wed}: not logged`) }).click();
  await ev.getByRole("button", { name: "Red" }).last().click();
  await ev.getByText("Saved · Red · \u22122 points").waitFor();
  const ad = p.locator("section", { has: p.getByRole("heading", { name: "Adler" }) });
  await ad.getByRole("button", { name: new RegExp(`${LM.thu}: not logged`) }).click();
  await ad.getByRole("button", { name: "0", exact: true }).last().click();
  await ad.getByText("Saved · 0 · \u22122 points").waitFor();
});

await step("Home stays simple; Points tab has the details", async () => {
  await p.goto(BASE + "/");
  const checkin = p.getByRole("heading", { name: "How was school today?" });
  const week = p.getByRole("heading", { name: "This week" });
  const empty = p.getByText("Nothing here yet"); // weekends: no check-in, and this family has no school items
  await checkin.or(week).or(empty).first().waitFor();
  assert(!(await p.getByText("How everyone's doing").count()), "detailed chart should not be on Home");
  await p.goto(BASE + `/points?month=${LM.month}`);
  await p.getByRole("heading", { name: "How everyone's doing" }).waitFor();
  await p.screenshot({ path: SHOTS + "/points-home.png", fullPage: true });
});

await step("kid view is big and simple", async () => {
  await p.goto(BASE + "/points/kids");
  await p.getByText("Pick Friday's movie").waitFor();
  await p.getByText(/of 4 points/).waitFor();
  await p.screenshot({ path: SHOTS + "/points-kids.png", fullPage: true });
});

await step("no page errors", async () => assert(p.errors.length === 0, p.errors.join(" | ")));
await browser.close();
done();
