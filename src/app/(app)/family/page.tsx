import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import { Card, ChildAvatar, PageTitle, SectionHeader } from "@/components/ui";
import { requireFamily } from "@/lib/server/context";

export const metadata = { title: "Family · Involved" };

const Row = ({ href, icon, label, meta }: { href: string; icon: IconName; label: string; meta?: string }) => (
  <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-3">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-mist text-forest">
      <Icon name={icon} className="h-[18px] w-[18px]" />
    </span>
    <span className="min-w-0 flex-1 text-[16px] font-bold leading-[22px] text-ink">{label}</span>
    {meta && <span className="shrink-0 text-[13px] font-medium text-muted">{meta}</span>}
    <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-slate-400" />
  </Link>
);

/** Family: the kids, the family routines, and everything account-related. */
export default async function FamilyPage() {
  const ctx = await requireFamily();
  const [{ count: openTasks }, { data: gmail }] = await Promise.all([
    ctx.supabase.from("items").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id).eq("kind", "task").is("completed_at", null),
    ctx.supabase.from("gmail_connections").select("id").eq("family_id", ctx.family.id),
  ]);
  const schoolName = (id: string | null) => ctx.schools.find((s) => s.id === id)?.name;

  return (
    <div className="space-y-6 pb-6">
      <PageTitle title={ctx.family.name} />

      {ctx.children.length > 0 && (
        <Card className="divide-y divide-line">
          {ctx.children.map((c) => (
            <Link key={c.id} href="/points" className="flex min-h-14 items-center gap-3 px-4 py-3">
              <ChildAvatar child={c} size="h-9 w-9 text-sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-bold leading-[22px] text-ink">{c.first_name}</span>
                {(c.grade || c.school_id) && <span className="block truncate text-[13px] font-medium leading-[18px] text-muted">{[c.grade, schoolName(c.school_id)].filter(Boolean).join(" · ")}</span>}
              </span>
              <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-slate-400" />
            </Link>
          ))}
        </Card>
      )}

      <section>
        <SectionHeader title="Routines" />
        <Card className="divide-y divide-line">
          <Row href="/points" icon="star" label="Points & prizes" />
          <Row href="/meeting" icon="heart" label="Family meeting" />
          <Row href="/tasks" icon="task" label="To-do list" meta={openTasks ? `${openTasks} open` : undefined} />
        </Card>
      </section>

      <section>
        <SectionHeader title="School info" />
        <Card className="divide-y divide-line">
          <Row href="/inbox" icon="megaphone" label="Announcements" />
          <Row href="/add" icon="camera" label="Add a photo or flyer" />
          <Row href="/connections" icon="plug" label="Email & connections" meta={gmail?.length ? `${gmail.length} connected` : "Not connected"} />
        </Card>
      </section>

      <section>
        <SectionHeader title="Account" />
        <Card className="divide-y divide-line">
          <Row href="/settings" icon="gear" label="Settings" meta={ctx.me.display_name} />
        </Card>
      </section>
    </div>
  );
}
