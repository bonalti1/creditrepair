import { publicPlans } from "@/lib/site/plans";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { packagePrices } from "@/lib/webinars/scripts";
import ScriptPage from "@/components/staff/webinars/ScriptPage";

// The host's script and run of show, printable (docs/WEBINARS.md, «During»).
// The two packages' prices come from the offered, attorney-approved plans
// (the same list as /precios); "[price]" until one is offered.

export default async function WebinarScript() {
  // Credalti DIY offered to the public (the switch on /equipo/planes): until then the scripts present Complete only.
  const diy = await diyOffered();
  const prices = packagePrices(await publicPlans("en", diy));
  return <ScriptPage prices={prices} diy={diy} />;
}
