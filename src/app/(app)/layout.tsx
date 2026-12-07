import { redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/supabase/server";
import TabBar from "@/components/TabBar";

// Every page inside (app) needs a login AND a household.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, member } = await getCurrentMember();
  if (!user) redirect("/login");
  if (!member) redirect("/onboarding");

  return (
    <div className="flex min-h-full flex-col">
      <main className="safe-top flex-1 px-4 pb-24 pt-4">{children}</main>
      <TabBar />
    </div>
  );
}
