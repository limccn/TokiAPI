// Compound session input: the namespace prefix is fixed; users edit only the slug.
// Session ids are composed through resolveHostSessionName per tokimeki-surfaces.md.
import { isValidHostSessionName, resolveHostSessionName } from "./hub-input";

/** Strip a leading `<namespace>.` from a pasted full session id. */
export function normalizeSessionSlug(namespace: string, raw: string): string {
  const trimmed = raw.trim();
  if (namespace.length === 0) {
    return trimmed;
  }
  const prefix = `${namespace}.`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

/**
 * Compose `<namespace>.<slug>` and validate the server-side pattern (max 64 chars).
 * An empty slug falls back to the caller-provided generated slug.
 */
export function composeSessionId(
  namespace: string,
  slug: string,
  generatedSlug: string,
): string {
  const bare = normalizeSessionSlug(namespace, slug);
  const session = resolveHostSessionName(bare, namespace, generatedSlug);
  if (!isValidHostSessionName(session)) {
    throw new Error("Session name may use letters, digits, dot, dash and underscore (max 64)");
  }
  return session;
}
