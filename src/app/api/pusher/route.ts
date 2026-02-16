import Pusher from "pusher";
import { NextRequest, NextResponse } from "next/server";

const missing = ["PUSHER_APP_ID","PUSHER_KEY","PUSHER_SECRET","PUSHER_CLUSTER"]
  .filter(k => !process.env[k] || process.env[k] === "PASTE_YOUR_SECRET_HERE");

const pusher = missing.length === 0
  ? new Pusher({
      appId:   process.env.PUSHER_APP_ID!,
      key:     process.env.PUSHER_KEY!,
      secret:  process.env.PUSHER_SECRET!,
      cluster: process.env.PUSHER_CLUSTER!,
      useTLS:  true,
    })
  : null;

export async function POST(req: NextRequest) {
  if (!pusher) {
    console.error("[termchat] Missing env vars:", missing);
    return NextResponse.json(
      { error: `Missing env vars: ${missing.join(", ")}. Add them to .env.local and restart.` },
      { status: 500 }
    );
  }

  const { room, sender, cipher, id, ts } = await req.json().catch(() => ({}));
  if (!room || !sender || !cipher) {
    return NextResponse.json({ error: "Missing fields: room, sender, cipher" }, { status: 400 });
  }

  try {
    await pusher.trigger(`room-${room}`, "msg", { sender, cipher, id, ts });
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[termchat] Pusher error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
