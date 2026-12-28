import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/mongodb";
import Event from "@/models/Event";
import Account from "@/models/Account";
import { readSession } from "@/lib/auth";

export async function GET() {
  try {
    const session = await readSession();

    if (!session || !["SUPER_ADMIN", "ORGANIZER"].includes(session.role)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    await connectDB();

    let events;

    if (session.role === "SUPER_ADMIN") {
      events = await Event.find({})
        .select("name status description")
        .sort({ createdAt: -1 })
        .lean();
    } else {
      const account = await Account.findById(session.sub)
        .select("eventId status")
        .exec();

      if (!account || account.status !== "ACTIVE" || !account.eventId) {
        return NextResponse.json({
          ok: true,
          events: [],
        });
      }

      events = await Event.find({
        _id: account.eventId,
      })
        .select("name status description")
        .lean();
    }

    return NextResponse.json({
      ok: true,
      events,
    });
  } catch (error: unknown) {
    console.error("EVENT FETCH ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to load events.",
      },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await readSession();

    if (session?.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    await connectDB();

    const { name, description } = await req.json();

    if (!name?.trim()) {
      return NextResponse.json(
        { ok: false, error: "Event name is required" },
        { status: 400 },
      );
    }

    const event = await Event.create({
      name: name.trim(),
      description,
      createdBy: session.sub,
    });

    return NextResponse.json({ ok: true, event }, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to create event.",
      },
      { status: 400 },
    );
  }
}
