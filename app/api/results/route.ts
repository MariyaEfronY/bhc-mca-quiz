import { NextRequest, NextResponse } from "next/server";

import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";

import Account from "@/models/Account";
import Team from "@/models/Team";
import Evaluation from "@/models/Evaluation";

interface TeamResult {
  teamId: string;
  teamName: string;
  score: number;
}

export async function GET(req: NextRequest) {
  try {
    const session = await readSession();

    if (!session || !["SUPER_ADMIN", "ORGANIZER"].includes(session.role)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const eventId = req.nextUrl.searchParams.get("eventId");

    if (!eventId) {
      return NextResponse.json(
        { ok: false, error: "Event is required" },
        { status: 400 },
      );
    }

    await connectDB();

    // Validate organizer event access.
    if (session.role === "ORGANIZER") {
      const account = await Account.findById(session.sub)
        .select("assignedEventIds status")
        .lean<any>();

      if (
        !account ||
        account.status !== "ACTIVE" ||
        !account.assignedEventIds?.some((id: any) => String(id) === eventId)
      ) {
        return NextResponse.json(
          { ok: false, error: "Event access denied" },
          { status: 403 },
        );
      }
    }

    const [teams, evaluations] = await Promise.all([
      Team.find({ eventId }).select("name").lean<any[]>(),

      Evaluation.find({ eventId }).select("teamId marksAwarded").lean<any[]>(),
    ]);

    const sums = new Map<string, number>();

    for (const evaluation of evaluations) {
      const teamId = String(evaluation.teamId);

      sums.set(
        teamId,
        (sums.get(teamId) || 0) + Number(evaluation.marksAwarded || 0),
      );
    }

    const results: TeamResult[] = teams
      .map(
        (team: any): TeamResult => ({
          teamId: String(team._id),
          teamName: team.name,
          score: sums.get(String(team._id)) || 0,
        }),
      )
      .sort((a: TeamResult, b: TeamResult) => b.score - a.score);

    return NextResponse.json(
      {
        ok: true,
        results,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("RESULTS API ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to load results",
      },
      { status: 500 },
    );
  }
}
