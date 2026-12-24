import { NextResponse, type NextRequest } from "next/server";
import { supabaseUser } from "@/lib/supabase/server";

// POST only, so a link or image can't log someone out by accident.
export async function POST(request: NextRequest) {
  const sb = await supabaseUser();
  await sb.auth.signOut(); // ends this device's session and clears the cookies
  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
