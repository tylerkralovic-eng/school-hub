import { ImportanceControl } from "@/components/ImportanceControl";
import { notFound } from "next/navigation";
import { deleteItem } from "@/app/actions/items";
import { ConfirmButton } from "@/components/ActionForm";
import { ItemCard } from "@/components/ItemCard";
import { ItemForm } from "@/components/ItemForm";
import { PlanCard } from "@/components/PlanCard";
import { features } from "@/lib/env";
import { childRef, helperRef, memberRef } from "@/lib/plan";
import { PageTitle, SectionHeader, buttonClass } from "@/components/ui";
import { requireFamily } from "@/lib/server/context";
import { ITEM_SELECT, type ItemView } from "@/lib/server/items";
import { toFormValues, whoOptions } from "@/lib/server/itemform";

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string }> }) {
  const { id } = await params;
  const { back: backParam } = await searchParams;
  const ctx = await requireFamily();
  const { data } = await ctx.supabase.from("items").select(ITEM_SELECT).eq("id", id).eq("family_id", ctx.family.id).maybeSingle();
  if (!data) notFound();
  const item = data as ItemView;
  const showPlan = item.kind === "event" && item.category === "appointment";
  const [planRes, helpersRes, reqRes] = showPlan
    ? await Promise.all([
        ctx.supabase.from("item_plans").select("going, coverage, work_invite_sent_at").eq("item_id", item.id).maybeSingle(),
        ctx.supabase.from("helpers").select("id, name, phone, email").eq("family_id", ctx.family.id).order("created_at"),
        ctx.supabase.from("helper_requests").select("helper_id, status, created_at").eq("item_id", item.id).order("created_at", { ascending: false }),
      ])
    : [null, null, null];
  // Default plan: the child it's for is going.
  const going = planRes?.data?.going ?? (item.child_id ? [childRef(item.child_id)] : []);
  const latest = new Map<string, "pending" | "yes" | "no">();
  for (const r of reqRes?.data ?? []) if (!latest.has(r.helper_id)) latest.set(r.helper_id, r.status as "pending" | "yes" | "no");
  const back = backParam && backParam.startsWith("/") && !backParam.startsWith("//") ? backParam : item.kind === "event" ? "/calendar" : item.kind === "task" ? "/tasks" : "/inbox";

  return (
    <div className="space-y-6 pb-6">
      <PageTitle title={item.title} />
      <ItemCard item={item} ctx={ctx} />
      {(item.kind === "task" || item.kind === "event") && !item.completed_at && item.category !== "appointment" && (
        <ImportanceControl id={item.id} priority={item.priority} optional={item.optional} isTask={item.kind === "task"} />
      )}
      {showPlan && (
        <PlanCard
          itemId={item.id}
          meRef={memberRef(ctx.userId)}
          going={going}
          coverage={planRes?.data?.coverage ?? null}
          inviteSentAt={planRes?.data?.work_invite_sent_at ?? null}
          canEmail={features.email()}
          requests={[...latest].map(([id, status]) => ({ helperRef: helperRef(id), status }))}
          people={[
            ...ctx.children.map((c) => ({ ref: childRef(c.id), name: c.first_name, kind: "child" as const })),
            ...ctx.members.map((m) => ({ ref: memberRef(m.user_id), name: m.display_name, kind: "member" as const, workEmail: m.work_email })),
            ...(helpersRes?.data ?? []).map((h) => ({ ref: helperRef(h.id), name: h.name, kind: "helper" as const, phone: h.phone, email: h.email })),
          ]}
        />
      )}
      <section>
        <SectionHeader title="Edit" />
        <ItemForm back={back} values={toFormValues(item, ctx.family.timezone)} whoOptions={whoOptions(ctx)} members={ctx.members.map((m) => ({ id: m.user_id, name: m.display_name }))} />
      </section>
      <form action={deleteItem}>
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="back" value={back} />
        <ConfirmButton message="Delete this item for everyone in your family?" className={`${buttonClass.danger} w-full`}>Delete</ConfirmButton>
      </form>
    </div>
  );
}
