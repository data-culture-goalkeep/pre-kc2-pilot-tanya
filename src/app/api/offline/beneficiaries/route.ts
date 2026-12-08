import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/require-authenticated-user";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { clampLimit, nextCursor } from "@/lib/offline/paging";
import { isOfflineEnabled } from "@/lib/offline/status";

export const dynamic = "force-dynamic";

function respond(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  if (!isOfflineEnabled()) return respond({ message: "Not found." }, 404);
  try {
    await requireAuthenticatedUser();
  } catch {
    return respond({ message: "Sign in to download beneficiaries." }, 401);
  }

  try {
    const client = createServerSupabaseClient();
    const params = new URL(request.url).searchParams;
    const after = params.get("after");
    const limit = clampLimit(params.get("limit"));
    let query = client.from("beneficiaries").select("beneficiary_id,name_of_child,program,status");
    if (after) query = query.gt("beneficiary_id", after);
    const { data, error } = await query.order("beneficiary_id").limit(limit);
    if (error || !data) return respond({ message: "Download unavailable." }, 503);
    return respond({ beneficiaries: data, nextCursor: nextCursor(data, limit) });
  } catch {
    return respond({ message: "Download unavailable." }, 503);
  }
}
