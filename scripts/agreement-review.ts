// Local only. No database, approvals or client data. Redirect stdout to a private review file.
import { readFileSync } from "node:fs";
import { agreementDocuments, documentText, documentHash, disclosureHash } from "../src/lib/agreement/documents";
import { agreementReadiness } from "../src/lib/agreement/readiness";
import { STATUTE_TEXTS } from "../src/lib/agreement/statutes";
import { resolveTerms, withPlan } from "../src/lib/agreement/terms";
import { readPlanSnapshot } from "../src/lib/billing/plans";

const path = process.argv[2];
const plan = path ? readPlanSnapshot(JSON.parse(readFileSync(path, "utf8"))) : null;
if (path && (!plan || plan.terms.type === "diy_subscription")) throw new Error("Supply a Complete plan snapshot without client information.");
const terms = withPlan(resolveTerms(), plan);
const readiness = agreementReadiness({ state: "TX", demo: false, terms });
const lines = [
  "# Credalti Complete · Texas · counsel review",
  "Review only. This export cannot authorize signatures, charges, mail or outreach.",
  "Agreement version " + readiness.version,
  "Payment terms use " + (plan ? plan.key + " v" + plan.version + " · " + plan.termsHash : "the environment fee schedule. Supply a plan snapshot to review a catalogue plan."),
  "Missing settings — " + (readiness.missing.map((m) => m.env).join(", ") || "none"),
  "Recorded version approval — " + (readiness.approved ? "matches" : "pending"),
  "Payment plan approval — " + (!plan ? "no plan provided" : readiness.planApproved ? "recorded" : "pending"),
  "## Review before release",
  "- [ ] Verify registration, service states, bond requirements, agent and cancellation channels.",
  "- [ ] Verify the estimated performance period against the 180-day provision of [Texas Finance Code §393.201](https://tcss.legis.texas.gov/resources/FI/htm/FI.393.htm). Check open-ended plans, extensions and each round.",
  "- [ ] Review each fee and evidence of completed work under [15 USC §1679b](https://www.law.cornell.edu/uscode/text/15/1679b). Assess telephone sales and billing restrictions under [16 CFR §310.4](https://www.law.cornell.edu/cfr/text/16/310.4).",
  "- [ ] Verify both languages, separate disclosures, consent, signature placement, timing, duplicate notices and the printable signed copy.",
  "- [ ] Review monitoring price, referral compensation, renewal and separate cancellation. Verify processors, retention and secure deletion against actual agreements.",
  "- [ ] Record reviewer, scope, approved versions, date, open issues and written evidence outside this export.",
  "## Statutory comparisons",
  ...Object.values(STATUTE_TEXTS).map(s => "- [" + (s.verified ? "x" : " ") + "] [" + s.citation + "](" + s.compareWith + ") — " + s.note),
];
for (const locale of ["en", "es"] as const) {
  lines.push("## " + locale.toUpperCase(), "Disclosure SHA-256 " + disclosureHash(readiness.version, locale, terms),
    "Agreement SHA-256 " + documentHash(readiness.version, locale, terms),
    ...agreementDocuments(locale, terms).map(documentText));
}
console.log(lines.join("\n\n"));
