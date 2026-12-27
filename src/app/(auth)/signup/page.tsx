import { SignUpForm } from "@/components/AuthForms";
import { Notice } from "@/components/ui";

export const metadata = { title: "Create account · Involved" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; email?: string }> }) {
  const { next, reset, email } = await searchParams;
  return (
    <>
      {reset && <div className="mb-4"><Notice tone="ok">Test account wiped. Sign up again to go through setup as a brand-new user.</Notice></div>}
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mb-6 mt-1 text-sm text-slate-500">
        Your family owns its Involved. Each parent gets their own login — no shared passwords.
      </p>
      <SignUpForm next={next} email={email} />
    </>
  );
}
