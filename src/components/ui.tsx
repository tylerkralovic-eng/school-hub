/** Presentational building blocks shared across screens (server-safe). */
import type { Child, ItemKind } from "@/lib/types";
import { Icon, type IconName } from "@/components/Icon";

// Brand child colors (see src/lib/kid-colors.ts). Stored keys stay as they were.
const kid = (c: string) => ({ chip: `bg-kid-${c}/12 text-kid-${c}`, dot: `bg-kid-${c}`, avatar: `bg-kid-${c} text-white`, ring: `ring-kid-${c}` });
// Literal class names so Tailwind generates them:
// bg-kid-berry/12 text-kid-berry bg-kid-berry ring-kid-berry bg-kid-blue/12 text-kid-blue bg-kid-blue ring-kid-blue
// bg-kid-ochre/12 text-kid-ochre bg-kid-ochre ring-kid-ochre bg-kid-teal/12 text-kid-teal bg-kid-teal ring-kid-teal
// bg-kid-plum/12 text-kid-plum bg-kid-plum ring-kid-plum bg-kid-forest/12 text-kid-forest bg-kid-forest ring-kid-forest
const palette: Record<string, { chip: string; dot: string; avatar: string; ring: string }> = {
  violet: kid("berry"),
  teal: kid("blue"),
  amber: kid("ochre"),
  sky: kid("teal"),
  rose: kid("plum"),
  emerald: kid("forest"),
};

export function colorOf(child: Pick<Child, "color">) {
  return palette[child.color] ?? palette.violet;
}

export function ChildAvatar({ child, size = "h-7 w-7 text-xs" }: { child: Pick<Child, "color" | "first_name">; size?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${size} ${colorOf(child).avatar}`}
      aria-hidden="true"
    >
      {child.first_name[0]?.toUpperCase()}
    </span>
  );
}

export function ChildChip({ child }: { child: Pick<Child, "color" | "first_name"> }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${colorOf(child).chip}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${colorOf(child).dot}`} />
      {child.first_name}
    </span>
  );
}

export function FamilyChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
      Whole family
    </span>
  );
}

const kindMeta: Record<ItemKind, { label: string; icon: IconName; style: string }> = {
  task: { label: "To do", icon: "task", style: "bg-mist text-forest" },
  event: { label: "Event", icon: "calendar", style: "bg-mist text-forest" },
  announcement: { label: "Notice", icon: "megaphone", style: "bg-mist text-forest" },
};

export function kindLabel(kind: ItemKind) {
  return kindMeta[kind].label;
}

export function KindIcon({ kind, small = false }: { kind: ItemKind; small?: boolean }) {
  const m = kindMeta[kind];
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-xl ${small ? "h-8 w-8" : "h-9 w-9"} ${m.style}`}>
      <Icon name={m.icon} className="h-[18px] w-[18px]" />
      <span className="sr-only">{m.label}</span>
    </span>
  );
}

export function SectionHeader({ title, action, id }: { title: string; action?: React.ReactNode; id?: string }) {
  return (
    <div className="mb-2 flex items-end justify-between gap-3 px-1">
      <h2 id={id} className="text-[20px] font-bold leading-[26px] text-ink">
        {title}
      </h2>
      {action}
    </div>
  );
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-1 pt-1">
      <div className="min-w-0">
        <h1 className="text-[28px] font-extrabold leading-[34px] tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] font-medium text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-[16px] border border-line bg-surface ${className}`}>
      {children}
    </div>
  );
}

export function EmptyState({ icon = "check", title, body, action }: { icon?: IconName; title: string; body: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-[16px] border border-line bg-surface px-5 py-8 text-center">
      <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-mist text-forest">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <p className="mt-3 font-bold text-ink">{title}</p>
      <div className="mt-1 text-sm text-slate-500">{body}</div>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "warn" | "error" | "ok"; title?: string; children: React.ReactNode }) {
  const styles = {
    info: "border-line bg-mist text-forest",
    warn: "border-[#e3d3b3] bg-[#f7efdf] text-[#5b3f12]",
    error: "border-rose-300 bg-rose-50 text-rose-950",
    ok: "border-emerald-300 bg-emerald-50 text-emerald-950",
  }[tone];
  const icon: IconName = tone === "ok" ? "check" : tone === "info" ? "info" : "alert";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-[16px] border p-4 text-sm ${styles}`}>
      <Icon name={icon} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? "mt-0.5 opacity-90" : ""}>{children}</div>
      </div>
    </div>
  );
}

export const inputClass =
  "w-full min-h-11 rounded-[12px] border border-line bg-surface px-3 py-2.5 text-[16px] text-ink placeholder:text-slate-400 focus:border-forest focus:outline-none focus:ring-4 focus:ring-mist disabled:bg-slate-50";

export const buttonClass = {
  primary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] bg-forest px-4 py-2.5 text-[14px] font-bold text-ivory transition-colors hover:bg-brand-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300",
  secondary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] border border-forest bg-surface px-4 py-2.5 text-[14px] font-bold text-forest transition-colors hover:bg-mist disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] border border-rose-200 bg-surface px-4 py-2.5 text-[14px] font-bold text-danger transition-colors hover:bg-rose-50 disabled:opacity-50",
  ghost: "inline-flex min-h-11 items-center gap-1 rounded-[12px] px-2 py-1 text-sm font-bold text-forest hover:bg-mist",
};

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
