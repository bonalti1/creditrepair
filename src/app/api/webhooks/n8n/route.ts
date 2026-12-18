import { NextResponse } from "next/server";
import { hasSharedSecret } from "@/lib/security/signatures";

// Legacy notification relays have no verified report or round identifier.
// Only the services that record those facts may queue client notifications.
export async function POST(req: Request) {
  if (!hasSharedSecret(req, process.env.N8N_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(
    { sent: false, code: "relay_retired", error: "Remove this relay. Verified report and round events use the scheduled messaging queue." },
    { status: 410 },
  );
}
