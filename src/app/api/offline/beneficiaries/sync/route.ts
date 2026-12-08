import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/lib/auth/require-authenticated-user";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { insertBeneficiary } from "@/lib/beneficiaries-store";
import { BENEFICIARIES_PATH } from "@/lib/beneficiaries";
import { isOfflineEnabled } from "@/lib/offline/status";
import { MAX_SYNC_BYTES, MAX_SYNC_ITEMS, type SyncResult } from "@/lib/offline/outbox";
import { decideBeneficiarySync } from "@/lib/offline/sync-decision";

export const dynamic = "force-dynamic";

function respond(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_SYNC_BYTES) throw new Error("Body too large or missing.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SYNC_BYTES) {
        await reader.cancel();
        throw new Error("Body too large.");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  if (!isOfflineEnabled()) return respond({ message: "Not found." }, 404);
  try {
    await requireAuthenticatedUser();
  } catch {
    return respond({ message: "Sign in to upload pending records." }, 401);
  }
  let body: unknown;
  try {
    body = await readBody(request);
  } catch {
    return respond({ message: "Invalid or oversized request." }, 400);
  }
  if (!isRecord(body) || !Array.isArray(body.changes) || body.changes.length > MAX_SYNC_ITEMS) {
    return respond({ message: "Send at most 25 changes." }, 400);
  }
  const changes: { id: string; beneficiary_id: string; payload: Record<string, unknown> }[] = [];
  const ids = new Set<string>();
  for (const change of body.changes) {
    if (!isRecord(change) || typeof change.id !== "string" || !change.id || change.id.length > 100 ||
        ids.has(change.id) || typeof change.beneficiary_id !== "string" || !isRecord(change.payload)) {
      return respond({ message: "Invalid change envelope." }, 400);
    }
    ids.add(change.id);
    changes.push({ id: change.id, beneficiary_id: change.beneficiary_id, payload: change.payload });
  }
  const results: SyncResult[] = [];
  try {
    const client = createServerSupabaseClient();
    async function exists(id: string) {
      const { data, error } = await client.from("beneficiaries").select("beneficiary_id").eq("beneficiary_id", id).maybeSingle();
      if (error) throw new Error("Could not check beneficiary.");
      return data !== null;
    }
    for (const change of changes) {
      const { id, beneficiary_id, payload } = change;
      try {
        const decision = decideBeneficiarySync(beneficiary_id, payload, false);
        if (decision.result === "rejected") {
          results.push({ id, ...decision });
          continue;
        }
        if (await exists(beneficiary_id)) {
          results.push({ id, result: "already_saved" });
          continue;
        }
        if (decision.result !== "insert") {
          results.push({ id, result: "error" });
          continue;
        }
        try {
          await insertBeneficiary(client, decision.input);
          results.push({ id, result: "saved" });
        } catch (error) {
          if (error instanceof Error && error.message === "That beneficiary ID already exists. Use a different ID." && await exists(beneficiary_id)) {
            results.push({ id, result: "already_saved" });
          } else {
            results.push({ id, result: "error" });
          }
        }
      } catch {
        results.push({ id, result: "error" });
      }
    }
    if (results.some((result) => result.result === "saved")) revalidatePath(BENEFICIARIES_PATH);
    return respond({ results });
  } catch {
    return respond({ message: "Upload unavailable." }, 503);
  }
}
