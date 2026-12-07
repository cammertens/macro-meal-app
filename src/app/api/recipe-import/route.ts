import { NextResponse, type NextRequest } from "next/server";
import { lookup } from "node:dns/promises";
import { requireMember, UsdaError } from "@/lib/usdaServer";
import { extractJsonLdRecipe, extractPageRecipe } from "@/lib/recipeImport";
import { isPrivateIp, urlProblem } from "@/lib/netGuard";

// POST /api/recipe-import  { url }  ->  { recipe } | { error }
// Fetches a recipe page and reads its schema.org JSON-LD (what recipe sites
// publish for Google), falling back to the page's own headings and lists. Signed-in members only; public addresses only.

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;

class ImportError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

async function assertPublic(url: URL) {
  const problem = urlProblem(url.toString());
  if (problem) throw new ImportError(problem);
  let addrs: { address: string }[];
  try {
    addrs = await lookup(url.hostname, { all: true });
  } catch {
    throw new ImportError("Couldn't find that website. Check the link.");
  }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new ImportError("That address isn't a public website.");
  }
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new ImportError("That page is too large to read.");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

async function fetchPage(start: string): Promise<{ html: string; finalUrl: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let url = new URL(start);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublic(url); // checked again on every redirect
      const res = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        cache: "no-store",
        headers: {
          "user-agent": "MacroMealsRecipeImport/1.0 (personal household app)",
          accept: "text/html,application/xhtml+xml",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new ImportError("The site redirected without saying where.");
        url = new URL(loc, url);
        continue;
      }
      if (res.status === 403 || res.status === 401 || res.status === 429) {
        throw new ImportError("That site blocks apps from reading its recipes. Copy the recipe and use Paste instead.", 502);
      }
      if (!res.ok) throw new ImportError(`The site answered with an error (${res.status}).`, 502);
      const type = res.headers.get("content-type") ?? "";
      if (type && !/html|xml/i.test(type)) throw new ImportError("That link isn't a web page.");
      return { html: await readCapped(res), finalUrl: url.toString() };
    }
    throw new ImportError("Too many redirects.");
  } catch (e) {
    if (e instanceof ImportError) throw e;
    if (e instanceof Error && e.name === "AbortError") throw new ImportError("The site took too long to answer.", 504);
    throw new ImportError("Couldn't load that page.", 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireMember();
    const body = (await req.json().catch(() => ({}))) as { url?: unknown };
    const raw = typeof body.url === "string" ? body.url.trim().slice(0, 2000) : "";
    if (!raw) throw new ImportError("Paste a recipe link first.");
    const { html, finalUrl } = await fetchPage(raw);
    const recipe = extractJsonLdRecipe(html, finalUrl) ?? extractPageRecipe(html, finalUrl);
    if (!recipe) {
      throw new ImportError("Couldn't find a recipe on that page. Copy the ingredients and steps and use Paste instead.", 422);
    }
    return NextResponse.json({ recipe });
  } catch (e) {
    if (e instanceof UsdaError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Import failed." }, { status: 500 });
  }
}
