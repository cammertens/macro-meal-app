import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import SplitForm from "./SplitForm";

export default async function SplitPage({ params }: { params: Promise<{ recipeId: string }> }) {
  const { recipeId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(recipeId)) notFound();
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  if (!member) notFound();

  const [{ data: r }, { data: ings }] = await Promise.all([
    supabase.from("recipes").select("id, title, steps").eq("id", recipeId).maybeSingle(),
    supabase.from("recipe_ingredients").select("food_id, position, original_text").eq("recipe_id", recipeId).order("position"),
  ]);
  if (!r) notFound();
  const rows = (ings ?? []) as { food_id: string; position: number; original_text: string | null }[];
  const { data: foods } = await supabase.from("foods").select("id, name").in("id", [...new Set(rows.map((i) => i.food_id))]);
  const names = new Map(((foods ?? []) as { id: string; name: string }[]).map((f) => [f.id, f.name]));

  return (
    <section className="space-y-4">
      <Link href={`/cookbook/recipes/${r.id}`} className="text-sm text-brand">‹ {r.title}</Link>
      <SplitForm
        recipeId={r.id}
        title={r.title}
        steps={r.steps ?? []}
        ingredients={rows.map((i) => ({
          position: i.position,
          // The recipe's own line is easiest to recognise.
          text: i.original_text?.split(" · ")[0] || names.get(i.food_id) || "Ingredient",
        }))}
      />
    </section>
  );
}
