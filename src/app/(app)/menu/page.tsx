import Link from "next/link";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import AddProfile from "./AddProfile";
import InviteCode from "./InviteCode";
import SignOutButton from "./SignOutButton";

export default async function MenuPage() {
  const supabase = await createClient();
  const { member } = await getCurrentMember();

  const [{ data: household }, { data: members }] = await Promise.all([
    supabase.from("households").select("name, invite_code").maybeSingle(),
    supabase.from("members").select("id, display_name, role, user_id").order("sort_order").order("created_at"),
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
          {members?.map((m) => {
            // You can open your own profile and no-login profiles; other people's stats are private.
            const canOpen = m.id === member?.id || m.user_id === null;
            const row = (
              <>
                <span>
                  {m.display_name}
                  {m.id === member?.id && <span className="text-stone-400"> (you)</span>}
                </span>
                <span className="text-sm text-stone-400">
                  {m.user_id ? m.role : "no login"}
                  {canOpen && " ›"}
                </span>
              </>
            );
            return (
              <li key={m.id}>
                {canOpen ? (
                  <Link href={`/menu/profile/${m.id}`} className="flex justify-between py-2">
                    {row}
                  </Link>
                ) : (
                  <div className="flex justify-between py-2">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
        {member && <AddProfile householdId={member.household_id} full={(members?.length ?? 0) >= 8} />}
      </div>

      {household && <InviteCode initialCode={household.invite_code} />}

      <SignOutButton />
    </section>
  );
}
