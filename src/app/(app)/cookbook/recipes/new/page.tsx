import { redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/supabase/server";
import RecipeEditor from "../RecipeEditor";
import { loadEditorData } from "../loadEditor";

export default async function NewRecipePage({ searchParams }: { searchParams: Promise<{ addedFood?: string; sauce?: string }> }) {
  const { member } = await getCurrentMember();
  if (!member) redirect("/onboarding");
  const { addedFood, sauce } = await searchParams;
  const { foods } = await loadEditorData(null);
  return <RecipeEditor foods={foods} recipe={null} addedFoodId={addedFood ?? null} asSauce={sauce === "1"} />;
}
