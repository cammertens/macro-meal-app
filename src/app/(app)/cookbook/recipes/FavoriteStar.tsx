"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Your own star on a recipe. Each person has their own favorites. */
export default function FavoriteStar({
  recipeId,
  memberId,
  householdId,
  initial,
  onChange,
  size = "text-2xl",
}: {
  recipeId: string;
  memberId: string | null;
  householdId: string | null;
  initial: boolean;
  onChange?: (fav: boolean) => void;
  size?: string;
}) {
  const [fav, setFav] = useState(initial);
  const [busy, setBusy] = useState(false);
  if (!memberId || !householdId) return null;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    const next = !fav;
    setFav(next);
    onChange?.(next);
    setBusy(true);
    const supabase = createClient();
    const { error } = next
      ? await supabase.from("recipe_favorites").insert({ household_id: householdId, member_id: memberId, recipe_id: recipeId })
      : await supabase.from("recipe_favorites").delete().eq("member_id", memberId).eq("recipe_id", recipeId);
    // 23505 = already starred (e.g. tapped on two devices); that's the state we wanted.
    if (error && error.code !== "23505") {
      setFav(!next);
      onChange?.(!next);
      alert("Couldn't update favorite. Check your connection.");
    }
    setBusy(false);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={fav ? "Remove from favorites" : "Add to favorites"}
      aria-pressed={fav}
      className={`${size} leading-none ${fav ? "text-amber-500" : "text-stone-300"}`}
    >
      {fav ? "★" : "☆"}
    </button>
  );
}
