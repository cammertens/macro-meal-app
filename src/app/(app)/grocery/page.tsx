import { redirect } from "next/navigation";

// The list lives on Home now; old links and bookmarks land there.
export default function GroceryPage() {
  redirect("/home");
}
