import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import ProfileEditor, { type HistoryRow, type WeightRow } from "./ProfileEditor";

// Your own profile, or a no-login profile (e.g. a kid) that anyone in the
// household can manage. Other people's body stats are private: the database
// won't return them, so we don't open an empty form for them.
export default async function ProfilePage({ params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = await params;
  const supabase = await createClient();
  const { user, member: me } = await getCurrentMember();
  if (!user || !me) notFound();

  const { data: member } = await supabase
    .from("members")
    .select("id, household_id, display_name, user_id, target_kcal, target_protein_g, target_fat_g, target_carbs_g, goal_label")
    .eq("id", memberId)
    .maybeSingle();
  if (!member) notFound();

  const isSelf = member.user_id === user.id;
  const canManage = isSelf || member.user_id === null;

  if (!canManage) {
    return (
      <section className="space-y-4">
        <BackLink />
        <h1 className="text-2xl font-bold">{member.display_name}</h1>
        <p className="rounded-xl bg-white p-4 text-sm text-stone-600 shadow-sm">
          Body stats and weight are private to each person. Only {member.display_name} can see and change them.
        </p>
      </section>
    );
  }

  const [{ data: priv }, { data: weights }, { data: history }, { data: members }, { data: household }] =
    await Promise.all([
      supabase
        .from("member_private")
        .select("formula_sex, birth_date, height_cm, activity_level, body_fat_pct, bmr_method, manual_bmr_kcal")
        .eq("member_id", memberId)
        .maybeSingle(),
      supabase
        .from("weight_logs")
        .select("id, logged_on, weight_kg")
        .eq("member_id", memberId)
        .order("logged_on", { ascending: false })
        .limit(14),
      supabase
        .from("target_history")
        .select("id, field, old_value, new_value, changed_by, changed_at")
        .eq("member_id", memberId)
        .order("changed_at", { ascending: false })
        .limit(30),
      supabase.from("members").select("user_id, display_name"),
      supabase.from("households").select("unit_system").maybeSingle(),
    ]);

  // Every member gets a private row from a trigger; if it's missing something is wrong.
  if (!priv) notFound();

  const namesByUser: Record<string, string> = {};
  for (const m of members ?? []) if (m.user_id) namesByUser[m.user_id] = m.display_name;

  return (
    <section className="space-y-6">
      <BackLink />
      <ProfileEditor
        member={{
          id: member.id,
          displayName: member.display_name,
          isSelf,
          noLogin: member.user_id === null,
          targetKcal: member.target_kcal,
          targetProteinG: member.target_protein_g,
          targetFatG: member.target_fat_g,
          targetCarbsG: member.target_carbs_g,
          goalLabel: member.goal_label,
        }}
        householdId={member.household_id}
        stats={{
          formulaSex: priv.formula_sex,
          birthDate: priv.birth_date,
          heightCm: priv.height_cm === null ? null : Number(priv.height_cm),
          activityLevel: priv.activity_level,
          bodyFatPct: priv.body_fat_pct === null ? null : Number(priv.body_fat_pct),
          bmrMethod: priv.bmr_method,
          manualBmrKcal: priv.manual_bmr_kcal,
        }}
        weights={(weights ?? []).map(
          (w): WeightRow => ({ id: w.id, loggedOn: w.logged_on, weightKg: Number(w.weight_kg) }),
        )}
        history={(history ?? []).map(
          (h): HistoryRow => ({
            id: h.id,
            field: h.field,
            oldValue: h.old_value,
            newValue: h.new_value,
            changedBy: h.changed_by ? (namesByUser[h.changed_by] ?? "Someone") : "Someone",
            changedAt: h.changed_at,
          }),
        )}
        unitSystem={household?.unit_system === "metric" ? "metric" : "us"}
      />
    </section>
  );
}

function BackLink() {
  return (
    <Link href="/menu" className="text-sm text-brand">
      ‹ Menu
    </Link>
  );
}
