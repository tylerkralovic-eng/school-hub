import { BASE, assert, done, launch, signUp, step, uid } from "./lib.mjs";

const SHOTS = process.env.SHOTS ?? "/tmp";
const { browser, newPhone } = await launch();
const p = await newPhone();
const morganEmail = `morgan-${uid()}@e2e.local`;
let inviteLink;

async function answer(text) {
  const typeInstead = p.getByRole("button", { name: "Type instead" });
  if (await typeInstead.isVisible()) await typeInstead.click();
  await p.getByLabel("Your answer").fill(text);
  await p.getByRole("button", { name: "Done" }).click();
}

console.log("Voice setup");

await step("sign up → email first (one tap), then a spoken question, not a chat", async () => {
  await signUp(p, `tyler-${uid()}@e2e.local`);
  await p.waitForURL("**/onboarding");
  await p.getByRole("heading", { name: "Let's set up your family" }).waitFor();
  assert(await p.getByText("First, your school emails").isVisible(), "email step should come first");
  await p.screenshot({ path: SHOTS + "/setup-1-email.png", fullPage: true });
  await p.getByRole("button", { name: "Continue" }).click(); // Gmail isn't configured in tests
  await p.getByRole("heading", { name: "Tell me about your family." }).waitFor();
  await p.screenshot({ path: SHOTS + "/setup-2-family.png", fullPage: true });
});

await step("half-finished setup can't be skipped", async () => {
  const inSix = new Date(Date.now() + 6 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);
  await p.goto(BASE + "/calendar?month=" + inSix); // the test calendar's teacher workday is 6 days out
  await p.waitForURL("**/onboarding");
  await p.getByRole("heading", { name: "Tell me about your family." }).waitFor();
});

await step("one answer → kids, grades, schools (looked up meanwhile) → confirm", async () => {
  await answer("I'm Tyler. Everley is in 2nd grade at Maple Elementary, and Adler is in pre-K at Little Oaks Preschool. My wife Morgan helps too.");
  await p.getByRole("heading", { name: "Here's what I heard" }).waitFor();
  assert((await p.getByLabel("Your name").inputValue()) === "Tyler", "parent name");
  assert((await p.getByLabel("Everley's school").inputValue()) === "Maple Elementary", "Everley's school");
  assert((await p.getByLabel("Adler's grade").inputValue()) === "Pre-K", "Adler's grade");
  if (process.env.SLOW_LOOKUP) {
    // The school lookup is still running: fixing a name and moving on must not wait for it.
    assert(await p.getByText(/Looking up Maple Elementary/).isVisible(), "lookup should still be running");
    await p.getByLabel("Adler's grade").fill("Pre-K");
    const t0 = Date.now();
    await p.getByRole("button", { name: "Yes, that's us" }).click();
    await p.getByRole("heading", { name: "Who else should get updates?" }).waitFor({ timeout: 5000 });
    console.log(`     (moved on in ${((Date.now() - t0) / 1000).toFixed(1)}s while the lookup was still running)`);
    await p.getByRole("button", { name: "Just me" }).click();
    await p.getByRole("heading", { name: /teachers let you know/ }).waitFor();
    await p.getByRole("button", { name: "Type instead" }).click();
    await p.getByLabel("Your answer").fill("Everley gets a smiley face each day: green is great, yellow is a warning, red means trouble.");
    await p.getByRole("button", { name: "Done" }).click();
    await p.getByRole("heading", { name: "Here's how I'll count it" }).waitFor({ timeout: 5000 });
    console.log("     (points understood while the lookup was still running)");
    await browser.close();
    done(); // this mode only checks the slow-lookup path
  }
  await p.getByText(/Found \[Test\] Maple Elementary/).waitFor({ timeout: 30000 });
  await p.screenshot({ path: SHOTS + "/setup-3-confirm.png", fullPage: true });
  await p.getByRole("button", { name: "Yes, that's us" }).click();
});

await step("asks who else should get updates (partner from the spoken answer is already listed)", async () => {
  await p.getByRole("heading", { name: "Who else should get updates?" }).waitFor();
  assert((await p.getByLabel("Person 1 name").inputValue()) === "Morgan", "partner not prefilled");
  await p.getByRole("button", { name: "Invite them" }).or(p.getByRole("button", { name: "Continue" })).first().click();
  await p.getByText("Add Morgan's email, or remove them.").waitFor();
  await p.getByLabel("Morgan's email").fill(morganEmail);
  await p.getByRole("button", { name: "Add someone" }).click();
  await p.getByLabel("Person 2 name").fill("Grandma Sue");
  await p.getByLabel("Grandma Sue's email").fill(`sue-${uid()}@e2e.local`);
  await p.screenshot({ path: SHOTS + "/setup-3b-people.png", fullPage: true });
  await p.getByRole("button", { name: "Invite them" }).click();
});

await step("points by voice, with something other than stars", async () => {
  await p.getByRole("heading", { name: /How do Everley and Adler's teachers let you know/ }).waitFor();
  await answer("Everley gets a smiley face each day: green is great, yellow is a warning, red means trouble. Adler brings home 3 tokens if the whole day went well.");
  await p.getByRole("heading", { name: "Here's how I'll count it" }).waitFor({ timeout: 30000 });
  await p.screenshot({ path: SHOTS + "/setup-4-points.png", fullPage: true });
  await p.getByRole("button", { name: "Looks right — start tracking" }).click();
});

await step("live within seconds, with an invite link", async () => {
  await p.getByRole("heading", { name: "You're live!" }).waitFor({ timeout: 60000 });
  assert(await p.getByText(/3 school dates are already on your calendar/).isVisible(), "school dates missing");
  await p.getByLabel("Invitation link for Grandma Sue").waitFor();
  await p.screenshot({ path: SHOTS + "/setup-5-live.png", fullPage: true });
  inviteLink = await p.getByLabel("Invitation link for Morgan").inputValue();
  assert(inviteLink.includes("/invite/"), "no invite link");
  await p.getByRole("button", { name: "Open Involved" }).click();
  await p.waitForURL((u) => u.pathname === "/");
});

await step("the app is already loaded: kids, school dates, points, school email rule", async () => {
  assert(await p.getByRole("radiogroup", { name: "Filter by child" }).getByRole("radio", { name: /Everley/ }).isVisible(), "kids missing");
  const inSix = new Date(Date.now() + 6 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);
  await p.goto(BASE + "/calendar?month=" + inSix); // the test calendar's teacher workday is 6 days out
  await p.getByText("[Test] Teacher workday – no school").first().waitFor();
  await p.goto(BASE + "/points");
  assert(await p.getByText(/Daily colors|smiley/i).first().isVisible(), "points tracking missing");
  await p.goto(BASE + "/connections");
  await p.getByText("Advanced settings").click();
  assert(await p.getByText("@example.org", { exact: true }).isVisible(), "school email domain rule missing");
  await p.screenshot({ path: SHOTS + "/chat-home.png", fullPage: true });
});

await step("Quick question keeps learning (which kids use Remind?)", async () => {
  await p.goto(BASE + "/");
  await p.screenshot({ path: SHOTS + "/chat-home-before-q.png", fullPage: true });
  await p.getByRole("region", { name: "Quick question" }).waitFor();
  const text = await p.getByRole("region", { name: "Quick question" }).textContent();
  assert(/Which of your kids|What school/.test(text), "unexpected question: " + text);
  if (/Which of your kids get messages through Remind/.test(text)) {
    await p.getByRole("region", { name: "Quick question" }).getByRole("button", { name: "Adler" }).click();
    await p.getByRole("button", { name: "Save" }).click();
    await p.getByText(/match messages to the right kid/).waitFor();
  }
  await p.screenshot({ path: SHOTS + "/chat-quickq.png", fullPage: true });
});

await step("Morgan joins from the invite link", async () => {
  const m = await newPhone();
  await m.goto(inviteLink);
  await m.getByRole("link", { name: "Create account" }).click();
  await m.getByLabel("Email").fill(morganEmail);
  await m.getByLabel("Password").fill("Testpassword123");
  await m.getByRole("button", { name: "Create account" }).click();
  await m.getByLabel("Your first name").fill("Morgan");
  await m.getByRole("button", { name: "Join family" }).click();
  await m.waitForURL((u) => u.pathname === "/");
  assert(await m.getByRole("radiogroup", { name: "Filter by child" }).getByRole("radio", { name: /Adler/ }).isVisible(), "Morgan doesn't see the family");
});

await step("test accounts: Start over wipes the login, so the same email signs up as a new user", async () => {
  const t = await newPhone();
  const email = `sam+test${uid()}@e2e.local`;
  await signUp(t, email);
  await t.waitForURL("**/onboarding");
  await t.getByRole("button", { name: "Continue" }).click();
  await t.getByRole("heading", { name: "Tell me about your family." }).waitFor();
  t.once("dialog", (d) => d.accept());
  await t.getByRole("button", { name: "Test · Start over" }).click();
  await t.waitForURL("**/signup**");
  await t.getByText("Test account wiped").waitFor();
  assert((await t.getByLabel("Email").inputValue()) === email, "email not prefilled");
  await signUp(t, email);
  await t.waitForURL("**/onboarding");
  await t.getByRole("heading", { name: "Let's set up your family" }).waitFor();
});

await step("no page errors", async () => assert(p.errors.length === 0, p.errors.join(" | ")));
await browser.close();
done();
