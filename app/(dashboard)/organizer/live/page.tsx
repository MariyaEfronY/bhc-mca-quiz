
"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import {
    Play,
    Pause,
    Eye,
    SkipForward,
    SkipBack,
    Monitor,
    RadioTower,
    RefreshCw,
    Users,
    Settings2,
    CheckCircle2,
    XCircle,
    Timer,
    ListOrdered,
    ArrowRight,
    ShieldCheck,
    Send,
    RotateCcw,
} from "lucide-react";

type Event = {
    _id: string;
    name: string;
};

type Team = {
    _id: string;
    name: string;
};

type LiveOption = {
    key: string;
    type: "TEXT" | "IMAGE";
    text?: string;
    imageUrl?: string | null;
};

type Round = {
    roundNumber: number;
    name: string;
    enabled: boolean;
    questionsPerTeam: number;

    timer: {
        enabled: boolean;
        scope: "TEAM" | "QUESTION";
        durationSeconds: number;
    };

    revealMode: "MANUAL" | "AFTER_TEAM" | "AFTER_QUESTION";
    allowPass: boolean;
    allowReturnToPassed: boolean;

    scoring?: {
        correctMarks: number;
        incorrectMarks: number;
        negativeMarks: number;
    };
};

type ReviewQuestion = {
    id: string;
    questionText?: string;
    questionType?: string;
    questionImageUrl?: string | null;
    options: LiveOption[];
    selectedOption: string | null;
    correctAnswer?: string;
    decision: "CORRECT" | "INCORRECT" | "PASS";
    marksAwarded: number;
};

type LiveState = {
    roundNumber: number;
    status: string;
    questionIndex: number;
    answerRevealed: boolean;
    selectedOption: string | null;

    timer?: {
        enabled: boolean;
        scope: "TEAM" | "QUESTION";
        durationSeconds: number;
    };

    remainingSeconds?: number | null;

    team?: {
        name: string;
        code: string;
    };

    question?: {
        id: string;
        questionText?: string;
        questionType?: string;
        questionImageUrl?: string | null;
        options: LiveOption[];
        correctAnswer?: string;
        explanation?: string;
    };

    revealedQuestions?: ReviewQuestion[];
    evaluatedAt?: string | null;
    totalMarks?: number;
};

const terminalStates = [
    "TEAM_COMPLETED",
    "TIME_EXPIRED",
    "ROUND_COMPLETED",
];

function formatTime(seconds: number) {
    const safe = Math.max(0, seconds);

    const minutes = Math.floor(safe / 60);
    const remaining = safe % 60;

    return `${String(minutes).padStart(2, "0")}:${String(
        remaining,
    ).padStart(2, "0")}`;
}

function ConfigItem({
    label,
    value,
    enabled,
}: {
    label: string;
    value: string;
    enabled?: boolean;
}) {
    return (
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {label}
            </p>

            <div className="mt-2 flex items-center gap-2">
                {enabled !== undefined &&
                    (enabled ? (
                        <CheckCircle2
                            size={15}
                            className="text-emerald-500"
                        />
                    ) : (
                        <XCircle
                            size={15}
                            className="text-slate-400"
                        />
                    ))}

                <span className="text-sm font-black text-slate-800">
                    {value}
                </span>
            </div>
        </div>
    );
}

export default function Live() {
    const [events, setEvents] = useState<Event[]>([]);
    const [eventId, setEventId] = useState("");

    const [teams, setTeams] = useState<Team[]>([]);
    const [rounds, setRounds] = useState<Round[]>([]);

    const [roundNumber, setRoundNumber] = useState(1);
    const [teamId, setTeamId] = useState("");

    const [live, setLive] = useState<LiveState | null>(null);

    const [status, setStatus] = useState("READY");
    const [busy, setBusy] = useState(false);
    const [savingAnswer, setSavingAnswer] = useState(false);

    const [message, setMessage] = useState("");
    const [countdown, setCountdown] = useState<number | null>(null);

    const [selectedOption, setSelectedOption] =
        useState<string | null>(null);

    const refreshInProgress = useRef(false);
    const refreshTimer = useRef<ReturnType<
        typeof setTimeout
    > | null>(null);

    const selectedRound = useMemo(
        () => rounds.find((r) => r.roundNumber === roundNumber),
        [rounds, roundNumber],
    );

    const currentStatus = live?.status || status;

    const active = [
        "RUNNING",
        "PAUSED",
        "ANSWERED",
        "REVEALED",
    ].includes(currentStatus);

    const isTerminal = terminalStates.includes(currentStatus);

    const timerEnabled =
        selectedRound?.timer?.enabled === true;

    const currentQuestion = (live?.questionIndex ?? 0) + 1;

    const questionLimit =
        selectedRound?.questionsPerTeam ?? 1;

    const remaining = countdown;

    // ------------------------------------------------------------
    // LOAD EVENTS
    // ------------------------------------------------------------

    useEffect(() => {
        let alive = true;

        async function loadEvents() {
            try {
                const response = await fetch("/api/events", {
                    cache: "no-store",
                });

                const data = await response.json();

                if (!alive) return;

                setEvents(data.events || []);

                if (data.events?.length) {
                    setEventId(data.events[0]._id);
                }
            } catch {
                if (alive) {
                    setMessage("Unable to load events.");
                }
            }
        }

        void loadEvents();

        return () => {
            alive = false;
        };
    }, []);

    // ------------------------------------------------------------
    // LOAD TEAMS AND ROUND CONFIGURATION
    // ------------------------------------------------------------

    useEffect(() => {
        if (!eventId) return;

        let alive = true;

        async function loadEventData() {
            try {
                const [teamResponse, roundResponse] =
                    await Promise.all([
                        fetch(`/api/teams?eventId=${eventId}`, {
                            cache: "no-store",
                        }),

                        fetch(`/api/rounds?eventId=${eventId}`, {
                            cache: "no-store",
                        }),
                    ]);

                const [teamData, roundData] =
                    await Promise.all([
                        teamResponse.json(),
                        roundResponse.json(),
                    ]);

                if (!alive) return;

                setTeams(teamData.teams || []);

                const enabledRounds = (roundData.rounds || [])
                    .filter((round: Round) => round.enabled)
                    .sort(
                        (a: Round, b: Round) =>
                            a.roundNumber - b.roundNumber,
                    );

                setRounds(enabledRounds);

                if (
                    enabledRounds.length &&
                    !enabledRounds.some(
                        (round: Round) =>
                            round.roundNumber === roundNumber,
                    )
                ) {
                    setRoundNumber(
                        enabledRounds[0].roundNumber,
                    );
                }

                if (!enabledRounds.length) {
                    setMessage(
                        "No enabled rounds found for this event.",
                    );
                }
            } catch {
                if (alive) {
                    setMessage(
                        "Unable to load event configuration.",
                    );
                }
            }
        }

        void loadEventData();

        return () => {
            alive = false;
        };
    }, [eventId]);

    // ------------------------------------------------------------
    // REFRESH LIVE STATE
    // ------------------------------------------------------------

    const refreshLiveState = useCallback(async () => {
        if (!eventId || refreshInProgress.current) return;

        refreshInProgress.current = true;

        try {
            const url = `/api/projector/state/${eventId}?view=organizer`;

            const response = await fetch(url, {
                cache: "no-store",
                credentials: "same-origin",
            });

            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                console.error("LIVE STATE API ERROR:", {
                    url,
                    status: response.status,
                    response: data,
                });

                setMessage(
                    `Live state error (${response.status}): ${data.error || "Unable to fetch live state"
                    }`
                );

                return;
            }

            if (!data.live) {
                setLive(null);
                setStatus("READY");
                setSelectedOption(null);
                return;
            }

            if (data.live.roundNumber !== roundNumber) {
                setLive(null);
                setStatus("READY");
                setSelectedOption(null);
                return;
            }

            setLive(data.live);
            setStatus(data.live.status);
            setSelectedOption(data.live.selectedOption ?? null);

        } catch (error) {
            console.error("Live state refresh failed:", error);
            setMessage("Unable to communicate with the live server.");
        } finally {
            refreshInProgress.current = false;
        }
    }, [eventId, roundNumber]);

    useEffect(() => {
        void refreshLiveState();

        const interval = window.setInterval(() => {
            void refreshLiveState();
        }, 3000);

        return () => {
            window.clearInterval(interval);

            if (refreshTimer.current) {
                clearTimeout(refreshTimer.current);
            }
        };
    }, [refreshLiveState]);

    // ------------------------------------------------------------
    // LOCAL TIMER
    // ------------------------------------------------------------

    useEffect(() => {
        if (
            !timerEnabled ||
            !live?.timer?.enabled ||
            live.remainingSeconds == null
        ) {
            setCountdown(null);
            return;
        }

        setCountdown(live.remainingSeconds);

        if (live.status !== "RUNNING") return;

        const interval = window.setInterval(() => {
            setCountdown((previous) =>
                previous === null
                    ? null
                    : Math.max(0, previous - 1),
            );
        }, 1000);

        return () => window.clearInterval(interval);
    }, [
        live?.remainingSeconds,
        live?.status,
        live?.timer?.enabled,
        timerEnabled,
    ]);

    // ------------------------------------------------------------
    // ORGANIZER ACTION
    // ------------------------------------------------------------

    async function action(actionName: string) {
        if (!eventId || !roundNumber || busy) return;

        setBusy(true);
        setMessage("");

        try {
            const response = await fetch(
                "/api/live/control",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        action: actionName,
                        eventId,
                        roundNumber,
                        teamId,
                    }),
                },
            );

            const data = await response.json();

            if (!response.ok) {
                setMessage(data.error || "Action failed.");
                return;
            }

            setStatus(data.status);

            setMessage(
                `${actionName.replaceAll("_", " ")} completed successfully.`,
            );

            await refreshLiveState();
        } catch {
            setMessage(
                "Unable to communicate with the live server.",
            );
        } finally {
            setBusy(false);
        }
    }

    // ------------------------------------------------------------
    // SAVE ORGANIZER SELECTED ANSWER
    // ------------------------------------------------------------

    async function selectAnswer(optionKey: string) {
        if (
            !eventId ||
            !live ||
            savingAnswer ||
            !["RUNNING", "PAUSED"].includes(live.status)
        ) {
            return;
        }

        if (selectedOption === optionKey) return;

        setSavingAnswer(true);
        setMessage("");

        try {
            const response = await fetch(
                "/api/live/answer",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        eventId,
                        roundNumber,
                        optionKey,
                    }),
                },
            );

            const data = await response.json();

            if (!response.ok) {
                setMessage(
                    data.error || "Unable to save answer.",
                );

                await refreshLiveState();
                return;
            }

            setSelectedOption(data.selectedOption);

            setLive((previous) => {
                if (!previous) return previous;

                return {
                    ...previous,
                    selectedOption: data.selectedOption,
                };
            });

            setMessage("Team answer recorded successfully.");
        } catch (error) {
            console.error("Answer selection error:", error);

            setMessage("Unable to save the selected answer.");
        } finally {
            setSavingAnswer(false);
        }
    }

    // ------------------------------------------------------------
    // NAVIGATION
    // ------------------------------------------------------------

    const canStart =
        Boolean(eventId) &&
        Boolean(teamId) &&
        Boolean(selectedRound?.enabled) &&
        !active &&
        !isTerminal;

    const canPause =
        !busy && currentStatus === "RUNNING";

    const canResume =
        !busy && currentStatus === "PAUSED";

    const canReveal =
        !busy &&
        selectedRound?.revealMode === "MANUAL" &&
        ["RUNNING", "ANSWERED"].includes(currentStatus) &&
        !live?.answerRevealed;

    const canNext =
        !busy &&
        ["RUNNING", "PAUSED", "ANSWERED", "REVEALED"].includes(
            currentStatus,
        );

    const canPrevious =
        !busy &&
        currentStatus !== "READY" &&
        Boolean(live) &&
        Number(live?.questionIndex) > 0 &&
        ["RUNNING", "PAUSED", "ANSWERED", "REVEALED"].includes(
            currentStatus,
        );

    const canComplete =
        !busy && !isTerminal && currentStatus !== "READY";

    const projectorUrl = eventId
        ? `/projector/${eventId}`
        : "#";

    // ------------------------------------------------------------
    // RENDER
    // ------------------------------------------------------------

    return (
        <div className="mx-auto max-w-7xl space-y-6 pb-10">

            {/* HEADER */}

            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <div className="flex items-center gap-2 text-[10px] font-black tracking-[.2em] text-electric">
                        <RadioTower size={14} />
                        BOOTFETE 2K27 · EVENT OPERATIONS
                    </div>

                    <h1 className="mt-2 text-3xl font-black text-ink">
                        Live Control Room
                    </h1>

                    <p className="mt-1 text-sm text-slate-500">
                        Manage teams, questions, timers and live presentations.
                    </p>
                </div>

                <a
                    href={projectorUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary flex items-center justify-center gap-2"
                >
                    <Monitor size={16} />
                    Open Projector
                    <ArrowRight size={14} />
                </a>
            </div>

            {/* SELECTORS */}

            <section className="card grid gap-5 p-5 md:grid-cols-3">

                <label className="text-xs font-bold text-slate-600">
                    Select Event

                    <select
                        className="input mt-2"
                        value={eventId}
                        onChange={(e) => {
                            setEventId(e.target.value);
                            setLive(null);
                            setTeamId("");
                            setSelectedOption(null);
                            setStatus("READY");
                        }}
                    >
                        <option value="">Select event</option>

                        {events.map((event) => (
                            <option
                                key={event._id}
                                value={event._id}
                            >
                                {event.name}
                            </option>
                        ))}
                    </select>
                </label>

                <label className="text-xs font-bold text-slate-600">
                    Select Round

                    <select
                        className="input mt-2"
                        value={roundNumber}
                        onChange={(e) => {
                            setRoundNumber(Number(e.target.value));
                            setLive(null);
                            setSelectedOption(null);
                            setStatus("READY");
                        }}
                    >
                        {rounds.map((round) => (
                            <option
                                key={round.roundNumber}
                                value={round.roundNumber}
                            >
                                Round {round.roundNumber} · {round.name}
                            </option>
                        ))}
                    </select>
                </label>

                <label className="text-xs font-bold text-slate-600">
                    Select Team

                    <select
                        className="input mt-2"
                        value={teamId}
                        onChange={(e) => setTeamId(e.target.value)}
                        disabled={active}
                    >
                        <option value="">Select team</option>

                        {teams.map((team) => (
                            <option
                                key={team._id}
                                value={team._id}
                            >
                                {team.name}
                            </option>
                        ))}
                    </select>
                </label>

            </section>

            {/* ROUND CONFIGURATION */}

            {selectedRound && (
                <section className="card overflow-hidden">

                    <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center">

                        <div className="flex items-center gap-3">
                            <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-electric">
                                <Settings2 size={19} />
                            </div>

                            <div>
                                <h2 className="font-black text-ink">
                                    Round {selectedRound.roundNumber} Configuration
                                </h2>

                                <p className="text-xs text-slate-400">
                                    Live settings loaded from MongoDB
                                </p>
                            </div>
                        </div>

                        <span className="pill bg-emerald-50 text-emerald-600">
                            <CheckCircle2 size={12} className="mr-1 inline" />
                            CONFIGURATION ACTIVE
                        </span>

                    </div>

                    <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">

                        <ConfigItem
                            label="Round Status"
                            value={selectedRound.enabled ? "Enabled" : "Disabled"}
                            enabled={selectedRound.enabled}
                        />

                        <ConfigItem
                            label="Questions Per Team"
                            value={String(selectedRound.questionsPerTeam)}
                        />

                        <ConfigItem
                            label="Timer"
                            value={selectedRound.timer.enabled ? "Enabled" : "Disabled"}
                            enabled={selectedRound.timer.enabled}
                        />

                        <ConfigItem
                            label="Timer Scope"
                            value={selectedRound.timer.scope}
                        />

                        <ConfigItem
                            label="Configured Duration"
                            value={
                                selectedRound.timer.enabled
                                    ? formatTime(selectedRound.timer.durationSeconds)
                                    : "No timer"
                            }
                        />

                        <ConfigItem
                            label="Answer Reveal"
                            value={selectedRound.revealMode.replaceAll("_", " ")}
                        />

                        <ConfigItem
                            label="Pass Questions"
                            value={selectedRound.allowPass ? "Allowed" : "Disabled"}
                            enabled={selectedRound.allowPass}
                        />

                        <ConfigItem
                            label="Return to Passed"
                            value={
                                selectedRound.allowReturnToPassed
                                    ? "Allowed"
                                    : "Disabled"
                            }
                            enabled={selectedRound.allowReturnToPassed}
                        />

                    </div>

                    <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs text-slate-500">
                        <ShieldCheck
                            size={14}
                            className="mr-2 inline text-emerald-500"
                        />
                        Organizer controls follow this round's database configuration.
                    </div>

                </section>
            )}

            {/* LIVE STATUS */}

            <section className="grid gap-4 md:grid-cols-3">

                <div className="card p-5">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-400">
                            SESSION STATUS
                        </span>

                        <RadioTower
                            size={17}
                            className="text-electric"
                        />
                    </div>

                    <h3 className="mt-3 text-xl font-black text-ink">
                        {currentStatus.replaceAll("_", " ")}
                    </h3>

                    <p className="mt-1 text-xs text-slate-400">
                        Current live session
                    </p>
                </div>

                <div className="card p-5">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-400">
                            CURRENT TEAM
                        </span>

                        <Users
                            size={17}
                            className="text-electric"
                        />
                    </div>

                    <h3 className="mt-3 truncate text-xl font-black text-ink">
                        {live?.team?.name || "Not started"}
                    </h3>

                    <p className="mt-1 text-xs text-slate-400">
                        {live?.team?.code || "Waiting for team"}
                    </p>
                </div>

                <div className="card p-5">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-400">
                            QUESTION PROGRESS
                        </span>

                        <ListOrdered
                            size={17}
                            className="text-electric"
                        />
                    </div>

                    <h3 className="mt-3 text-xl font-black text-ink">
                        {active || isTerminal
                            ? `${Math.min(currentQuestion, questionLimit)} / ${questionLimit}`
                            : `0 / ${questionLimit}`}
                    </h3>

                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                            className="h-full rounded-full bg-electric transition-all"
                            style={{
                                width: `${active || isTerminal
                                    ? Math.min(
                                        100,
                                        (currentQuestion / questionLimit) * 100,
                                    )
                                    : 0
                                    }%`,
                            }}
                        />
                    </div>
                </div>

            </section>

            {/* TIMER */}

            {selectedRound && (
                <section className="card overflow-hidden">

                    <div className="flex items-center gap-3 border-b border-slate-100 p-5">
                        <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-500">
                            <Timer size={20} />
                        </div>

                        <div>
                            <h2 className="font-black text-ink">
                                Timer Management
                            </h2>

                            <p className="text-xs text-slate-400">
                                Database-configured countdown
                            </p>
                        </div>
                    </div>

                    {!selectedRound.timer.enabled ? (
                        <div className="p-6 text-center">
                            <XCircle
                                className="mx-auto text-slate-300"
                                size={30}
                            />

                            <p className="mt-3 font-black text-slate-500">
                                Timer Disabled
                            </p>

                            <p className="mt-1 text-xs text-slate-400">
                                This round does not use a countdown.
                            </p>
                        </div>
                    ) : (
                        <div className="grid gap-5 p-5 md:grid-cols-3">

                            <div className="rounded-2xl bg-slate-50 p-5">
                                <p className="text-[10px] font-bold tracking-wider text-slate-400">
                                    CONFIGURED TIME
                                </p>

                                <p className="mt-3 text-3xl font-black text-ink">
                                    {formatTime(selectedRound.timer.durationSeconds)}
                                </p>
                            </div>

                            <div className="rounded-2xl bg-blue-50 p-5">
                                <p className="text-[10px] font-bold tracking-wider text-blue-400">
                                    REMAINING TIME
                                </p>

                                <p
                                    className={`mt-3 text-3xl font-black ${remaining !== null && remaining <= 10
                                        ? "text-rose-500"
                                        : "text-electric"
                                        }`}
                                >
                                    {remaining !== null
                                        ? formatTime(remaining)
                                        : "--:--"}
                                </p>
                            </div>

                            <div className="rounded-2xl bg-emerald-50 p-5">
                                <p className="text-[10px] font-bold tracking-wider text-emerald-500">
                                    TIMER SCOPE
                                </p>

                                <p className="mt-3 text-xl font-black text-emerald-700">
                                    {selectedRound.timer.scope}
                                </p>

                                <p className="mt-1 text-xs text-emerald-600">
                                    {selectedRound.timer.scope === "TEAM"
                                        ? "One countdown across all team questions"
                                        : "Countdown resets for each question"}
                                </p>
                            </div>

                        </div>
                    )}

                </section>
            )}

            {/* CURRENT QUESTION AND ANSWER SELECTION */}

            {active && live?.question && (
                <section className="card overflow-hidden">

                    <div className="flex items-center justify-between border-b border-slate-100 p-5">

                        <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                Current question
                            </p>

                            <h2 className="mt-1 text-xl font-black text-ink">
                                Question {live.questionIndex + 1}
                            </h2>
                        </div>

                        <span className="pill bg-blue-50 text-electric">
                            {live.status}
                        </span>

                    </div>

                    <div className="space-y-5 p-5">

                        {live.question.questionText && (
                            <h3 className="text-lg font-bold leading-relaxed text-ink">
                                {live.question.questionText}
                            </h3>
                        )}

                        {live.question.questionImageUrl && (
                            <img
                                src={live.question.questionImageUrl}
                                alt="Question"
                                className="max-h-80 w-full rounded-xl object-contain"
                            />
                        )}

                        <div>

                            <div className="mb-3 flex items-center justify-between">
                                <h3 className="font-black text-ink">
                                    Record Team Answer
                                </h3>

                                {selectedOption && (
                                    <span className="text-xs font-bold text-emerald-600">
                                        Selected: {selectedOption}
                                    </span>
                                )}
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">

                                {(live.question.options || []).map((option) => {
                                    const isSelected =
                                        selectedOption === option.key;

                                    return (
                                        <button
                                            key={option.key}
                                            type="button"
                                            disabled={
                                                savingAnswer ||
                                                !["RUNNING", "PAUSED"].includes(
                                                    live.status,
                                                )
                                            }
                                            onClick={() =>
                                                void selectAnswer(option.key)
                                            }
                                            className={`rounded-xl border-2 p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50 ${isSelected
                                                ? "border-emerald-500 bg-emerald-50"
                                                : "border-slate-200 bg-white hover:border-blue-400"
                                                }`}
                                        >

                                            <div className="flex items-center gap-3">

                                                <span
                                                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg font-black ${isSelected
                                                        ? "bg-emerald-500 text-white"
                                                        : "bg-slate-100 text-slate-600"
                                                        }`}
                                                >
                                                    {option.key}
                                                </span>

                                                <div className="min-w-0 flex-1">

                                                    {option.type === "IMAGE" &&
                                                        option.imageUrl ? (
                                                        <img
                                                            src={option.imageUrl}
                                                            alt={`Option ${option.key}`}
                                                            className="max-h-36 rounded-lg object-contain"
                                                        />
                                                    ) : (
                                                        <span className="text-sm font-bold text-slate-700">
                                                            {option.text ||
                                                                `Option ${option.key}`}
                                                        </span>
                                                    )}

                                                </div>

                                                {isSelected && (
                                                    <CheckCircle2
                                                        size={20}
                                                        className="shrink-0 text-emerald-600"
                                                    />
                                                )}

                                            </div>

                                        </button>
                                    );
                                })}

                            </div>

                            {savingAnswer && (
                                <p className="mt-3 text-xs font-semibold text-blue-600">
                                    Saving team answer...
                                </p>
                            )}

                            <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                                Select the option verbally answered by the team.
                                You can change the selection while the attempt is active.
                            </div>

                        </div>

                    </div>

                </section>
            )}

            {/* FINAL TEAM RESULTS */}

            {isTerminal && live?.evaluatedAt && (
                <section className="card border border-emerald-200 p-5">

                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="text-xl font-black text-ink">
                                Team Evaluation Completed
                            </h2>

                            <p className="mt-1 text-sm text-slate-500">
                                Final evaluation has been saved.
                            </p>
                        </div>

                        <CheckCircle2
                            className="text-emerald-500"
                            size={30}
                        />
                    </div>

                    <div className="mt-5 rounded-xl bg-emerald-50 p-5">
                        <p className="text-xs font-bold uppercase text-emerald-600">
                            Total Team Marks
                        </p>

                        <p className="mt-2 text-4xl font-black text-emerald-700">
                            {live.totalMarks ?? 0}
                        </p>
                    </div>

                    <div className="mt-5 space-y-3">

                        {(live.revealedQuestions || []).map(
                            (item, index) => (
                                <div
                                    key={`${item.id}-${index}`}
                                    className="rounded-xl border border-slate-200 p-4"
                                >

                                    <p className="font-bold text-ink">
                                        Question {index + 1}
                                    </p>

                                    <p className="mt-2 text-sm text-slate-600">
                                        {item.questionText}
                                    </p>

                                    <div className="mt-3 grid gap-2 sm:grid-cols-2">

                                        <p className="text-sm">
                                            <strong>Team answer:</strong>{" "}
                                            {item.selectedOption || "Passed"}
                                        </p>

                                        <p className="text-sm">
                                            <strong>Correct answer:</strong>{" "}
                                            {item.correctAnswer || "Not available"}
                                        </p>

                                        <p className="text-sm">
                                            <strong>Result:</strong>{" "}
                                            {item.decision}
                                        </p>

                                        <p className="text-sm">
                                            <strong>Marks:</strong>{" "}
                                            {item.marksAwarded}
                                        </p>

                                    </div>

                                </div>
                            ),
                        )}

                    </div>

                </section>
            )}

            {/* ORGANIZER CONTROLS */}

            <section className="card p-5">

                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">

                    <div className="flex items-center gap-3">
                        <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-electric">
                            <RadioTower size={19} />
                        </div>

                        <div>
                            <h2 className="font-black text-ink">
                                Organizer Controls
                            </h2>

                            <p className="text-xs text-slate-400">
                                Control the live presentation
                            </p>
                        </div>
                    </div>

                    <span className="pill bg-blue-50 text-electric">
                        {currentStatus}
                    </span>

                </div>

                {/* START TEAM */}

                {!active && !isTerminal && (
                    <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/50 p-4">

                        <p className="text-xs font-bold text-blue-700">
                            READY TO START
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                            Select a team and start its assigned questions.
                        </p>

                        <button
                            disabled={!canStart || busy}
                            onClick={() => void action("START_TEAM")}
                            className="btn-primary mt-4 flex w-full items-center justify-center gap-2 disabled:opacity-40 sm:w-auto"
                        >
                            <Play size={16} />
                            Start Team Attempt
                        </button>

                    </div>
                )}

                {/* ACTION BUTTONS */}

                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">

                    {currentStatus === "RUNNING" && (
                        <button
                            disabled={!canPause || busy}
                            onClick={() => void action("PAUSE")}
                            className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            <Pause size={16} />
                            Pause Attempt
                        </button>
                    )}

                    {currentStatus === "PAUSED" && (
                        <button
                            disabled={!canResume || busy}
                            onClick={() => void action("RESUME")}
                            className="btn-primary flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            <Play size={16} />
                            Continue Attempt
                        </button>
                    )}

                    {selectedRound?.revealMode === "MANUAL" && (
                        <button
                            disabled={!canReveal || busy}
                            onClick={() => void action("REVEAL")}
                            className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            <Eye size={16} />
                            Reveal Answer
                        </button>
                    )}

                    <button
                        disabled={!canPrevious || busy}
                        onClick={() => void action("PREVIOUS")}
                        className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                        <SkipBack size={16} />
                        Previous Question
                    </button>

                    <button
                        disabled={!canNext || busy}
                        onClick={() => void action("NEXT")}
                        className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                        <SkipForward size={16} />
                        Next Question
                    </button>

                    {selectedRound?.allowPass && (
                        <button
                            disabled={!canNext || busy}
                            onClick={() => void action("PASS")}
                            className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            <ArrowRight size={16} />
                            Pass Question
                        </button>
                    )}

                    {selectedRound?.allowReturnToPassed && (
                        <button
                            disabled={!canPrevious || busy}
                            onClick={() => void action("PREVIOUS")}
                            className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            <RotateCcw size={16} />
                            Return to Previous Question
                        </button>
                    )}

                    <button
                        disabled={!canComplete || busy}
                        onClick={() => void action("END_TEAM")}
                        className="btn-secondary flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                        <CheckCircle2 size={16} />
                        End Team
                    </button>

                    <button
                        disabled={!canComplete || busy}
                        onClick={() => {
                            if (
                                window.confirm(
                                    "Are you sure you want to complete this round?",
                                )
                            ) {
                                void action("END_ROUND");
                            }
                        }}
                        className="btn-secondary flex items-center justify-center gap-2 text-rose-600 disabled:opacity-40"
                    >
                        <XCircle size={16} />
                        Complete Round
                    </button>

                    <button
                        disabled={busy}
                        onClick={() => void refreshLiveState()}
                        className="btn-secondary flex items-center justify-center gap-2"
                    >
                        <RefreshCw size={16} />
                        Refresh Live State
                    </button>

                </div>

                {message && (
                    <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50 p-4 text-xs font-medium text-blue-700">
                        {message}
                    </div>
                )}

                <div className="mt-5 border-t border-slate-100 pt-4 text-[11px] leading-5 text-slate-400">
                    <ShieldCheck
                        size={13}
                        className="mr-1 inline"
                    />
                    Live session data is synchronized with the projector.
                    Organizer-selected answers are stored in MongoDB.
                </div>

            </section>

        </div>
    );
}