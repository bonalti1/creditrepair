export const WAITLIST_COPY = {
  en: {
    pending: "Saving…",
    invalid: "Check your email and state, then try again.",
    busy: "Too many attempts. Wait ten minutes and try again.",
    unavailable: "The waitlist is unavailable right now. Please try again later.",
    retry: "We couldn’t confirm your spot. Check your connection and try again.",
  },
  es: {
    pending: "Guardando…",
    invalid: "Revisa tu correo y estado e intenta de nuevo.",
    busy: "Demasiados intentos. Espera diez minutos e intenta de nuevo.",
    unavailable: "La lista de espera no está disponible ahora. Intenta más tarde.",
    retry: "No pudimos confirmar tu lugar. Revisa tu conexión e intenta de nuevo.",
  },
} as const;

export type WaitlistError = Exclude<keyof typeof WAITLIST_COPY.en, "pending">;

/** A successful HTTP response alone does not mean the waitlist entry was saved. */
export async function submitWaitlist(
  input: { email: string; state: string; locale: "es" | "en" },
  send: typeof fetch = fetch,
): Promise<WaitlistError | null> {
  try {
    const response = await send("/api/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, email: input.email.trim() }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 429) return "busy";
    if (response.status === 400) return "invalid";
    if (response.status === 503) return "unavailable";
    if (!response.ok) return "retry";
    const result = await response.json() as { ok?: boolean; stored?: boolean } | null;
    return result?.ok === true && result.stored === true ? null : "retry";
  } catch {
    return "retry";
  }
}
