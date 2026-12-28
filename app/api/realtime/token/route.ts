import { NextRequest, NextResponse } from "next/server";

import { readSession } from "@/lib/auth";
import connectDB from "@/lib/mongodb";

import { createRealtimeTokenRequest } from "@/lib/realtime";
import Event from "@/models/Event";
import Account from "@/models/Account";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const session = await readSession();

    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const eventId = req.nextUrl.searchParams.get("eventId") || session.eventId;

    if (!eventId) {
      return NextResponse.json(
        { ok: false, error: "Event ID is required." },
        { status: 400 },
      );
    }

    await connectDB();

    // Validate user role
    if (!["SUPER_ADMIN", "ORGANIZER", "PROJECTOR"].includes(session.role)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // Projector must use its assigned event
    if (session.role === "PROJECTOR" && session.eventId !== eventId) {
      return NextResponse.json(
        { ok: false, error: "Projector is assigned to another event." },
        { status: 403 },
      );
    }

    // Organizer event authorization
    if (session.role === "ORGANIZER") {
      const account = await Account.findById(session.sub)
        .select("eventId status permissions")
        .exec();

      if (
        !account ||
        account.status !== "ACTIVE" ||
        String(account.eventId) !== String(eventId)
      ) {
        return NextResponse.json(
          { ok: false, error: "Event access denied." },
          { status: 403 },
        );
      }
    }

    // Verify event
    const event = await Event.findById(eventId).select("_id status").exec();

    if (!event || event.status === "ARCHIVED") {
      return NextResponse.json(
        { ok: false, error: "Event unavailable." },
        { status: 403 },
      );
    }

    // Generate Ably token request
    const tokenRequest = await createRealtimeTokenRequest({
      role: session.role,
      eventId: String(eventId),
    });

    return NextResponse.json(tokenRequest, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("REALTIME TOKEN ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Realtime token failed",
      },
      { status: 500 },
    );
  }
}
