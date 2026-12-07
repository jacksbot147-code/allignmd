import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { checksToRows, evaluateRegistry } from "@/lib/registry-checks";

/** Best-effort. A missing table or a down registry must not block saving the profile. */
export async function runRegistryChecks(input: {
  providerId: string;
  fullName: string;
  npi: string | null;
  state?: string | null;
  checkedBy: string | null;
}) {
  try {
    const result = await evaluateRegistry({
      npi: input.npi,
      fullName: input.fullName,
      state: input.state,
    });
    const admin = createAdminClient();
    const rows = checksToRows(
      input.providerId,
      input.checkedBy,
      new Date().toISOString(),
      input.npi,
      result,
    );
    await admin.from("provider_registry_checks").insert(rows);
  } catch {
    // The check is advisory. The profile save already succeeded.
  }
}

export async function licenseStateFor(providerId: string): Promise<string | null> {
  try {
    const supabase = createClient();
    const { data } = await supabase
      .from("provider_credentials")
      .select("state")
      .eq("provider_id", providerId)
      .eq("type", "state_license")
      .not("state", "is", null)
      .limit(1);
    const state = data?.[0]?.state;
    return typeof state === "string" && state.trim() ? state.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export async function loadRegistryChecks(providerIds: string[]) {
  if (!providerIds.length) return [] as Array<Record<string, unknown>>;
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("provider_registry_checks")
      .select("provider_id, kind, status, summary, checked_at")
      .in("provider_id", providerIds)
      .order("checked_at", { ascending: false });
    if (error || !data) return [];
    return data;
  } catch {
    return [];
  }
}
