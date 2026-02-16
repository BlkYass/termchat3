import { NextResponse } from "next/server";

export async function GET() {
  const vars = {
    PUSHER_APP_ID:      process.env.PUSHER_APP_ID      ? `SET (${process.env.PUSHER_APP_ID})` : "MISSING",
    PUSHER_KEY:         process.env.PUSHER_KEY         ? `SET (${process.env.PUSHER_KEY})` : "MISSING",
    PUSHER_SECRET:      process.env.PUSHER_SECRET      ? (process.env.PUSHER_SECRET === "PASTE_YOUR_SECRET_HERE" ? "PLACEHOLDER — not filled in!" : `SET (length: ${process.env.PUSHER_SECRET.length})`) : "MISSING",
    PUSHER_CLUSTER:     process.env.PUSHER_CLUSTER     ? `SET (${process.env.PUSHER_CLUSTER})` : "MISSING",
  };
  return NextResponse.json(vars);
}
