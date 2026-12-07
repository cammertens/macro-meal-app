import { redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/supabase/server";
import OnboardingForm from "./OnboardingForm";

export default async function OnboardingPage() {
  const { user, member } = await getCurrentMember();
  if (!user) redirect("/login");
  if (member) redirect("/home");
  return <OnboardingForm />;
}
