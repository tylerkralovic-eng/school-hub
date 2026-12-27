import { SignInForm } from "@/components/AuthForms";
import { GoogleButton, OrDivider } from "@/components/GoogleButton";
import { Notice } from "@/components/ui";

export const metadata = { title: "Sign in · Involved" };


const GOOGLE_NOTES: Record<string, string> = {
  denied: "Google sign-in was cancelled.",
  state_mismatch: "That took a little long. Please try again.",
  unverified: "Google hasn't verified that email address yet, so it can't be used to sign in.",
  not_configured: "Google sign-in isn't available here yet.",
  error: "Google sign-in didn't work. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; google?: string }> }) {
  const { next, error, google } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mb-6 mt-1 text-sm text-slate-500">All your children&apos;s school updates in one place.</p>
      {google && <div className="mb-4"><Notice tone="error">{GOOGLE_NOTES[google] ?? GOOGLE_NOTES.error}</Notice></div>}
      <GoogleButton next={next} />
      <OrDivider />
      <SignInForm next={next} linkError={error === "link"} />
    </>
  );
}
