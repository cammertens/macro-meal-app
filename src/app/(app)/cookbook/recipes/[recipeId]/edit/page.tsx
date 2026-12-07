import { notFound, redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/supabase/server";
import RecipeEditor from "../../RecipeEditor";
import { loadEditorData } from "../../loadEditor";

export default async function EditRecipePage({
  params,
  searchParams,
}: {
  params: Promise<{ recipeId: string }>;
  searchParams: Promise<{ addedFood?: string }>;
}) {
  const { member } = await getCurrentMember();
  if (!member) redirect("/onboarding");
  const [{ recipeId }, { addedFood }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(recipeId)) notFound();
  const { foods, recipe } = await loadEditorData(recipeId);
  if (!recipe) notFound();
  return <RecipeEditor key={recipe.id} foods={foods} recipe={recipe} addedFoodId={addedFood ?? null} />;
}
