import { SignUpForm } from "@/components/AuthForms";
import { GoogleButton, OrDivider } from "@/components/GoogleButton";
import { Notice } from "@/components/ui";

export const metadata = { title: "Create account · Involved" };

const GOOGLE_NOTES: Record<string, string> = {
  denied: "Google sign-in was cancelled.",
  state_mismatch: "That took a little long. Please try again.",
  unverified: "Google hasn't verified that email address yet, so it can't be used to sign in.",
  not_configured: "Google sign-in isn't available here yet.",
  error: "Google sign-in didn't work. Please try again.",
};

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; email?: string; test?: string; google?: string }> }) {
  const { next, reset, email, test, google } = await searchParams;
  if (test)
    return (
      <>
        {reset && <div className="mb-4"><Notice tone="ok">Test account wiped. Start again as a brand-new family.</Notice></div>}
        {google && <div className="mb-4"><Notice tone="error">{GOOGLE_NOTES[google] ?? GOOGLE_NOTES.error}</Notice></div>}
        <h1 className="text-2xl font-semibold tracking-tight">Test run</h1>
        <p className="mb-6 mt-1 text-sm text-slate-500">
          Go through setup as a brand-new family. You sign in with your real Google account and it reads your real inbox, but everything lands in a separate test family that never touches your real one. Tap Reset at the top to wipe it and go again.
        </p>
        <GoogleButton test label="Start a test run with Google" />
      </>
    );
  return (
    <>
      {reset && <div className="mb-4"><Notice tone="ok">Test account wiped. Sign up again to go through setup as a brand-new user.</Notice></div>}
      {google && <div className="mb-4"><Notice tone="error">{GOOGLE_NOTES[google] ?? GOOGLE_NOTES.error}</Notice></div>}
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mb-6 mt-1 text-sm text-slate-500">
        Your family owns its Involved. Each parent gets their own login — no shared passwords.
      </p>
      <GoogleButton next={next} />
      <p className="mt-2 text-center text-xs text-slate-500">Signs you in and connects your school email in one step.</p>
      <OrDivider />
      <SignUpForm next={next} email={email} />
    </>
  );
}
