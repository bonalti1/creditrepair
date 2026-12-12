// The providers «Import Credit Report» offers (docs/FULFILLMENT.md,
// "Importing a credit report"), and whether «Import now» may call one.
// Browser-safe: the screen and the server read the same rule. The adapters
// (./identityiq.ts, ./smartcredit.ts) carry `importReady`; the server passes
// it here, so a provider becomes importable only by building its adapter.
//
// The rule: in the demo every provider runs end to end with the demo
// adapter's data. Outside it, a provider whose report access is not built
// answers "waiting for partner access" and is never called: we do not guess
// endpoints. The team uploads the PDF or saved page instead (the AI reader).

export const IMPORT_PROVIDERS = ["identityiq", "smartcredit"] as const;
export type ImportProvider = (typeof IMPORT_PROVIDERS)[number];

/** Where a run's report came from: a provider, an uploaded PDF or page, or the demo. */
export type ImportSource = ImportProvider | "upload" | "demo";

export const IMPORT_SOURCE_LABEL: Record<ImportSource, string> = {
  identityiq: "IdentityIQ",
  smartcredit: "SmartCredit",
  upload: "Upload",
  demo: "Demo",
};

export const IMPORT_SOURCE_LABEL_ES: Record<ImportSource, string> = {
  identityiq: "IdentityIQ",
  smartcredit: "SmartCredit",
  upload: "Archivo subido",
  demo: "Demo",
};

/** The settings each provider's real connection needs (also in .env.example and the launch checklist). */
export const PROVIDER_ENV: Record<ImportProvider, readonly string[]> = {
  identityiq: ["MONITORING_PROVIDER", "MONITORING_API_KEY", "MONITORING_API_BASE_URL"],
  smartcredit: ["SMARTCREDIT_API_KEY", "SMARTCREDIT_API_BASE_URL"],
};

/** IdentityIQ is the primary partner; SmartCredit is offered for clients who already use it. */
export const PROVIDER_NOTE: Record<"en" | "es", Record<ImportProvider, string>> = {
  en: { identityiq: "Primary partner", smartcredit: "For clients who already use it" },
  es: { identityiq: "Socio principal", smartcredit: "Para clientes que ya lo usan" },
};

export type ProviderGate = { ready: true } | { ready: false; code: "waiting_partner"; env: readonly string[] };

export function isImportProvider(value: unknown): value is ImportProvider {
  return typeof value === "string" && (IMPORT_PROVIDERS as readonly string[]).includes(value);
}

/** May «Import now» call this provider? The demo always may (with the demo adapter's data). */
export function providerImportGate(provider: ImportProvider, options: { demo: boolean; adapterReady: boolean }): ProviderGate {
  if (options.demo) return { ready: true };
  if (options.adapterReady) return { ready: true };
  return { ready: false, code: "waiting_partner", env: PROVIDER_ENV[provider] };
}

/** The words the screen and the history show for a provider that is not connected yet. */
export function waitingPartnerMessage(provider: ImportProvider, locale: "en" | "es"): string {
  const name = IMPORT_SOURCE_LABEL[provider];
  const env = PROVIDER_ENV[provider].join(", ");
  return locale === "es"
    ? `La importación de ${name} todavía no está conectada: esperamos el acceso a la API de socios. Mientras tanto, usa «Subir PDF / HTML guardado». (Necesita: ${env}.)`
    : `${name} import isn't connected yet: waiting for partner API access. Use Upload PDF / saved HTML meanwhile. (Needs: ${env}.)`;
}
