/**
 * Test families. Sign up with a plus-address (you+test1@gmail.com — mail still
 * reaches your inbox) and the family is marked as a sandbox: it can be reset
 * from the app in one tap. Real families can never be reset this way.
 */
export function isSandboxEmail(email: string | null | undefined): boolean {
  const local = (email ?? "").split("@")[0] ?? "";
  return /\+(test|sandbox|demo)/i.test(local);
}
