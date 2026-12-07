import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/require-authenticated-user";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { DATABASE_BATCH_SIZE } from "@/lib/beneficiaries";
import { isOfflineEnabled } from "@/lib/offline/status";
import type { OfflineBeneficiary } from "@/lib/offline/database";

export const dynamic = "force-dynamic";

function respond(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  if (!isOfflineEnabled()) return respond({ message: "Not found." }, 404);
  try {
    await requireAuthenticatedUser();
  } catch {
    return respond({ message: "Sign in to download beneficiaries." }, 401);
  }

  try {
    const client = createServerSupabaseClient();
    const beneficiaries: OfflineBeneficiary[] = [];
    for (let offset = 0; ; offset += DATABASE_BATCH_SIZE) {
      const { data, error } = await client.from("beneficiaries")
        .select("beneficiary_id,name_of_child,program,status")
        .order("beneficiary_id")
        .range(offset, offset + DATABASE_BATCH_SIZE - 1);
      if (error || !data) return respond({ message: "Download unavailable." }, 503);
      beneficiaries.push(...data);
      if (data.length < DATABASE_BATCH_SIZE) break;
    }
    return respond({ beneficiaries });
  } catch {
    return respond({ message: "Download unavailable." }, 503);
  }
}
