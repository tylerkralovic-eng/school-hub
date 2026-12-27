import { TrackingSetup } from "@/components/behavior/TrackingSetup";
import { requireFamily } from "@/lib/server/context";

export const metadata = { title: "Set up points · Involved" };

export default async function PointsSetupPage() {
  const ctx = await requireFamily();
  return (
    <div className="space-y-5 pb-6 pt-2">
      <TrackingSetup kidNames={ctx.children.map((c) => c.first_name)} eyebrow="Track school days" fill={false} />
    </div>
  );
}
