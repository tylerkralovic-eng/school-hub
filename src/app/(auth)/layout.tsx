import { BrandLandscape, BrandLogo } from "@/components/BrandLogo";

/** Sign-in / sign-up: the one place the full lockup and landscape appear. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="relative overflow-hidden bg-forest px-5 pb-16 pt-[max(48px,env(safe-area-inset-top))]">
        <BrandLandscape className="absolute inset-x-0 bottom-0 h-24 w-full" />
        <div className="relative mx-auto flex max-w-sm justify-center">
          <span className="hidden min-[360px]:inline-flex"><BrandLogo tone="dark" size="full" /></span>
          <span className="min-[360px]:hidden"><BrandLogo tone="dark" /></span>
        </div>
      </div>
      <div className="mx-auto w-full max-w-sm flex-1 px-5 py-8">{children}</div>
    </div>
  );
}
