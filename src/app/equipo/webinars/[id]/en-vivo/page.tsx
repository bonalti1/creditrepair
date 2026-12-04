import { publicPlans } from "@/lib/site/plans";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { packagePrices } from "@/lib/webinars/scripts";
import LiveConsole from "@/components/staff/webinars/LiveConsole";

// The moderator's live console (docs/WEBINARS.md, «During»): the counters,
// the copy-paste chat messages, the run-of-show timer with the three
// call-to-action moments, and the messages and leads arriving. Made for a
// laptop beside the stream; it works on a phone too.

export default async function WebinarLive() {
  // Credalti DIY offered to the public (the switch on /equipo/planes): until then the scripts present Complete only.
  const diy = await diyOffered();
  const prices = packagePrices(await publicPlans("en", diy));
  return <LiveConsole prices={prices} diy={diy} />;
}
