import { createClient, getCurrentMember } from "@/lib/supabase/server";
import GroceryList from "./GroceryList";

export default async function GroceryPage() {
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  const { data: household } = await supabase.from("households").select("unit_system").maybeSingle();
  return (
    <GroceryList
      householdId={member?.household_id ?? ""}
      unitSystem={household?.unit_system === "metric" ? "metric" : "us"}
    />
  );
}
