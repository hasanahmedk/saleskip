type Messages = Record<string, unknown>;

/**
 * Subset of the message catalogue for a route group, so pages that only use
 * a few namespaces (login, signup, join) don't ship the whole ~150 KB
 * catalogue to the client. `paths` are dotted ("Settings.roles") and keep
 * their nesting, so `useTranslations("Settings.roles")` still resolves.
 */
export function pickMessages(messages: Messages, paths: string[]): Messages {
  const out: Messages = {};
  for (const path of paths) {
    const parts = path.split(".");
    let src: unknown = messages;
    for (const part of parts) {
      src =
        src && typeof src === "object"
          ? (src as Messages)[part]
          : undefined;
    }
    if (src === undefined) continue;

    let dst = out;
    for (let i = 0; i < parts.length - 1; i++) {
      const next = dst[parts[i]];
      dst = (dst[parts[i]] =
        next && typeof next === "object" ? (next as Messages) : {}) as Messages;
    }
    dst[parts[parts.length - 1]] = src;
  }
  return out;
}
