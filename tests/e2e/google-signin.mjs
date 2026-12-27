import { BASE, assert, done, launch, onboard, signUp, step, uid } from "./lib.mjs";

// Needs the server started with SCHOOLHUB_TEST_MODE=1 SCHOOLHUB_FAKE_GOOGLE=1 (a stand-in for Google's screen).
const SHOTS = process.env.SHOTS ?? "/tmp";
const { browser, newPhone } = await launch();
console.log("Continue with Google");

await step("test run: one Google approval → signed in, email connected, straight to the first question", async () => {
  const p = await newPhone();
  await p.goto(BASE + "/signup?test=1");
  await p.getByRole("heading", { name: "Test run" }).waitFor();
  await p.getByRole("button", { name: "Start a test run with Google" }).click();
  await p.waitForURL("**/onboarding**");
  await p.getByRole("heading", { name: "Tell me about your family." }).waitFor();
  await p.getByText("Email connected · parent@example.com").waitFor();
  assert(await p.getByRole("button", { name: "Test · Start over" }).isVisible(), "test family should be resettable");
  await p.screenshot({ path: SHOTS + "/google-1-testrun.png", fullPage: true });

  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "Test · Start over" }).click();
  await p.waitForURL("**/signup?test=1&reset=1");
  await p.getByText("Test account wiped").waitFor();
  await p.getByRole("button", { name: "Start a test run with Google" }).click();
  await p.getByRole("heading", { name: "Tell me about your family." }).waitFor();
  await p.getByRole("button", { name: "Type instead" }).click();
  await p.getByLabel("Your answer").fill("I'm Morgan. Everley is in 1st grade at Frey Elementary.");
  await p.getByRole("button", { name: "Done" }).click();
  await p.getByRole("heading", { name: "Here's what I heard" }).waitFor();
  assert(await p.getByRole("checkbox", { name: /Add appointments from my email too/ }).isChecked(), "appointments should be on by default with email connected");
  await p.screenshot({ path: SHOTS + "/google-2-confirm.png", fullPage: true });
});

await step("returning parent: Google sign-in opens their existing family (no password)", async () => {
  const email = `pw-${uid()}@e2e.local`;
  const a = await newPhone();
  await signUp(a, email);
  await onboard(a, { family: "Google Family", kids: [["Ruby", "3rd", "Oak Elementary"]] });
  const b = await newPhone();
  await b.goto(BASE + "/login");
  assert(await b.getByRole("button", { name: "Continue with Google" }).isVisible(), "Google button missing on sign-in");
  await b.goto(`${BASE}/api/gmail/signin?fake_email=${encodeURIComponent(email)}`);
  await b.waitForURL((u) => u.pathname === "/");
  await b.goto(BASE + "/settings");
  await b.getByText("3rd · Oak Elementary").waitFor(); // their child, from their existing family
});

await step("new parent: Google sign-up skips the email step", async () => {
  const c = await newPhone();
  await c.goto(BASE + "/signup");
  assert(await c.getByRole("button", { name: "Continue with Google" }).isVisible(), "Google button missing on sign-up");
  await c.goto(`${BASE}/api/gmail/signin?fake_email=new-${uid()}@e2e.local`);
  await c.waitForURL("**/onboarding**");
  await c.getByRole("heading", { name: "Tell me about your family." }).waitFor();
  assert(!(await c.getByRole("button", { name: "Test · Start over" }).count()), "a real account must not look like a test family");
});

await step("Gmail-style address match: first.last@gmail.com account opens with firstlast@gmail.com from Google", async () => {
  const id = uid();
  const a = await newPhone();
  await signUp(a, `dot.ted${id}@gmail.com`);
  await onboard(a, { family: "Dot Family", kids: [["Mila", "1st", "Elm Elementary"]] });
  const b = await newPhone();
  await b.goto(`${BASE}/api/gmail/signin?fake_email=${encodeURIComponent(`DotTed${id}@gmail.com`)}`);
  await b.waitForURL((u) => u.pathname === "/");
  await b.goto(BASE + "/settings");
  await b.getByText("1st · Elm Elementary").waitFor(); // same family, not a new empty account
});

await browser.close();
done();
