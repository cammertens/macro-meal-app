import { createClient, getCurrentMember } from "@/lib/supabase/server";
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

      <div className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Members</h2>
        <ul className="mt-2 divide-y divide-stone-100">
          {members?.map((m) => (
            <li key={m.id} className="flex justify-between py-2">
              <span>
                {m.display_name}
                {m.id === member?.id && <span className="text-stone-400"> (you)</span>}
              </span>
              <span className="text-sm text-stone-400">{m.user_id ? m.role : "no login"}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-stone-500">Profiles and targets come in the next build step.</p>
      </div>

      {household && <InviteCode initialCode={household.invite_code} />}

      <SignOutButton />
    </section>
  );
}
