import Link from "next/link";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import { targetSummary } from "@/lib/targets";
import AddProfile from "./AddProfile";
import InviteCode from "./InviteCode";
import SignOutButton from "./SignOutButton";

export default async function MenuPage() {
  const supabase = await createClient();
  const { member } = await getCurrentMember();

  const [{ data: household }, { data: members }] = await Promise.all([
    supabase.from("households").select("name, invite_code").maybeSingle(),
    supabase.from("members").select("id, display_name, role, user_id, target_kcal, target_protein_g, target_fat_g, target_carbs_g").order("sort_order").order("created_at"),
  ]);

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">{household?.name ?? "Menu"}</h1>

      {member && (
        <Link href={`/menu/profile/${member.id}`} className="block rounded-xl bg-white p-4 shadow-sm">
          <span className="font-semibold">Your profile</span>
          <span className="block text-sm text-stone-500">Stats, weight and daily targets ›</span>
        </Link>
      )}

      <div className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Members</h2>
        <ul className="mt-2 divide-y divide-stone-100">
          {members?.map((m) => (
            // Anyone in the household can open anyone: the profile page shows targets only
            // for other people's logins. Their body stats and weight stay private.
            <li key={m.id}>
              <Link href={`/menu/profile/${m.id}`} className="block py-2">
                <span className="flex justify-between">
                  <span>
                    {m.display_name}
                    {m.id === member?.id && <span className="text-stone-400"> (you)</span>}
                  </span>
                  <span className="text-sm text-stone-400">{m.user_id ? m.role : "no login"} ›</span>
                </span>
                <span className="block text-sm text-stone-500">{targetSummary(m) ?? "No targets set yet"}</span>
              </Link>
            </li>
          ))}
        </ul>
        {member && <AddProfile householdId={member.household_id} full={(members?.length ?? 0) >= 8} />}
      </div>

      {household && <InviteCode initialCode={household.invite_code} />}

      <SignOutButton />
    </section>
  );
}
