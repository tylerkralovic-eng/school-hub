/** A family made by voice setup stays "pending" until the parent finishes; the app sends them back to /onboarding meanwhile. */
export const isSetupPending = (context: unknown) => Boolean((context as { setup_pending?: boolean } | null)?.setup_pending);
