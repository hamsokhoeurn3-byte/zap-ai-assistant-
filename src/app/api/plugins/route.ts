import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { listPluginsForUser } from "@/lib/plugins";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { plugins, summary, categories } = await listPluginsForUser(user);

    const search = (request.nextUrl.searchParams.get("search") || "")
      .trim()
      .toLowerCase();
    const category = (request.nextUrl.searchParams.get("category") || "").trim();
    const installedOnly =
      request.nextUrl.searchParams.get("installedOnly") === "true";

    const filtered = plugins.filter((plugin) => {
      if (installedOnly && !plugin.installed) return false;
      if (category && category !== "All" && plugin.category !== category) {
        return false;
      }
      if (search) {
        const haystack = `${plugin.name} ${plugin.description || ""} ${plugin.category} ${plugin.slug}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    return NextResponse.json({
      plugins: filtered,
      summary,
      categories,
      role: user.role,
    });
  } catch (error) {
    console.error("List plugins error:", error);
    return NextResponse.json(
      { error: "Unable to load plugins." },
      { status: 500 }
    );
  }
}
