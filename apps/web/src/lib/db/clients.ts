import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "@/lib/env";
import { type Db, toDbError } from "./port";

export function supabaseDb(client: SupabaseClient): Db {
  return {
    async rpc<T>(fn: string, p: Record<string, unknown> = {}): Promise<T> {
      const { data, error } = await client.rpc(fn, { p });
      if (error) throw toDbError(error);
      return data as T;
    },
  };
}

/**
 * The longest one database call may take. supabase-js sets no timeout of its own, so a call that hangs would keep the
 * function (and the memory it is billed for) alive until its maxDuration. Every route's maxDuration is longer than this,
 * so a hung call now fails as a db_error the route already handles.
 */
export const DB_CALL_TIMEOUT_MS = 30_000;

/** fetch with a limit of `ms` on top of any signal the caller passed. */
export function fetchWithin(ms: number): typeof fetch {
  return (input, init) => {
    const limit = AbortSignal.timeout(ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
    return fetch(input, { ...init, signal });
  };
}

/** The fetch both database clients use. */
export const timedFetch: typeof fetch = fetchWithin(DB_CALL_TIMEOUT_MS);

const NO_SESSION = {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: timedFetch },
} as const;
let service: Db | null = null;
let anon: Db | null = null;

/** Service role (secret key): server-only, always after an explicit membership check. */
export function serviceDb(): Db {
  if (!service) {
    const env = getEnv();
    service = supabaseDb(createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION));
  }
  return service;
}

/** Anon (publishable key): may call only public_* security-definer RPCs. */
export function publicDb(): Db {
  if (!anon) {
    const env = getEnv();
    anon = supabaseDb(
      createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, NO_SESSION),
    );
  }
  return anon;
}
