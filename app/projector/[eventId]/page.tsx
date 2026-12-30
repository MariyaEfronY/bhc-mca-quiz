"use client";

import { use, useEffect, useState } from "react";

import {
    Maximize2,
    MonitorPlay,
    Wifi,
    WifiOff,
    LogOut,
    Clock3,
    GraduationCap,
    Radio,
    Users,
    CheckCircle2,
    XCircle,
    MinusCircle,
    Trophy,
} from "lucide-react";

type ProjectorOption = {
    key: string;
    type: string;
    text?: string;
    imageUrl?: string | null;
};

type Decision = "CORRECT" | "INCORRECT" | "PASS";

type ProjectorQuestion = {
    id: string;
    sequence: number;
    questionText?: string;
    questionType: string;
    questionImageUrl?: string | null;

    correctAnswer?: string;
    selectedOption?: string | null;

    decision?: Decision;
    marksAwarded?: number;

    explanation?: string;
    options: ProjectorOption[];
};

type State = {
    roundNumber: number;
    status: string;
    questionIndex: number;
    answerRevealed: boolean;

    revealMode?: "MANUAL" | "AFTER_TEAM" | "AFTER_QUESTION";

    revealedQuestions?: ProjectorQuestion[];

    evaluatedAt?: string | null;
    totalMarks?: number;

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

    question?: ProjectorQuestion;
};

export default function Projector({
    params,
}: {
    params: Promise<{ eventId: string }>;
}) {
    const { eventId } = use(params);

    const [state, setState] = useState<State | null>(null);
    const [connected, setConnected] = useState(false);
    const [error, setError] = useState("");

    const [countdown, setCountdown] = useState<number | null>(null);

    // Fetch projector state every two seconds.
    useEffect(() => {
        let alive = true;
        let loading = false;

        const load = async () => {
            if (loading) return;

            loading = true;

            try {
                const response = await fetch(
                    `/api/projector/state/${eventId}`,
                    { cache: "no-store" },
                );

                if (
                    response.status === 401 ||
                    response.status === 403
                ) {
                    window.location.href = "/projector/login";
                    return;
                }

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(
                        data.error || "Unable to load projector state",
                    );
                }

                if (alive) {
                    setState(data.live);
                    setConnected(true);
                    setError("");
                }
            } catch (err) {
                if (alive) {
                    setConnected(false);

                    setError(
                        err instanceof Error
                            ? err.message
                            : "Connection lost",
                    );
                }
            } finally {
                loading = false;
            }
        };

        void load();

        const interval = window.setInterval(load, 2000);

        return () => {
            alive = false;
            window.clearInterval(interval);
        };
    }, [eventId]);

    // Synchronize countdown with server-provided remaining time.
    useEffect(() => {
        if (
            !state?.timer?.enabled ||
            state.remainingSeconds === null ||
            state.remainingSeconds === undefined
        ) {
            setCountdown(null);
            return;
        }

        setCountdown(state.remainingSeconds);

        if (state.status !== "RUNNING") {
            return;
        }

        const interval = window.setInterval(() => {
            setCountdown((previous) =>
                previous === null
                    ? null
                    : Math.max(0, previous - 1),
            );
        }, 1000);

        return () => window.clearInterval(interval);
    }, [
        state?.remainingSeconds,
        state?.status,
        state?.timer?.enabled,
    ]);

    async function logout() {
        try {
            await fetch("/api/projector/logout", {
                method: "POST",
            });
        } finally {
            window.location.href = "/projector/login";
        }
    }

    function fullscreen() {
        if (!document.fullscreenElement) {
            void document.documentElement.requestFullscreen?.();
        } else {
            void document.exitFullscreen?.();
        }
    }

    function formatTime(seconds: number) {
        const safeSeconds = Math.max(0, seconds);

        const minutes = Math.floor(safeSeconds / 60);
        const remaining = safeSeconds % 60;

        return `${String(minutes).padStart(2, "0")}:${String(
            remaining,
        ).padStart(2, "0")}`;
    }

    function isCorrectOption(
        correctAnswer: string | undefined,
        optionKey: string,
    ) {
        if (!correctAnswer) return false;

        const answers = correctAnswer
            .split(",")
            .map((answer) => answer.trim().toUpperCase());

        return answers.includes(optionKey.trim().toUpperCase());
    }

    function getDecisionStyle(decision?: Decision) {
        switch (decision) {
            case "CORRECT":
                return {
                    text: "CORRECT",
                    color: "text-emerald-300",
                    border: "border-emerald-400/30",
                    background: "bg-emerald-400/10",
                    icon: <CheckCircle2 size={20} />,
                };

            case "INCORRECT":
                return {
                    text: "INCORRECT",
                    color: "text-rose-300",
                    border: "border-rose-400/30",
                    background: "bg-rose-400/10",
                    icon: <XCircle size={20} />,
                };

            default:
                return {
                    text: "PASS",
                    color: "text-amber-300",
                    border: "border-amber-400/30",
                    background: "bg-amber-400/10",
                    icon: <MinusCircle size={20} />,
                };
        }
    }

    const active =
        state &&
        [
            "RUNNING",
            "PAUSED",
            "ANSWERED",
            "REVEALED",
            "TEAM_COMPLETED",
            "TIME_EXPIRED",
        ].includes(state.status);

    // Show the complete review only after evaluation.
    const teamReview =
        Boolean(state?.evaluatedAt) &&
        ["TEAM_COMPLETED", "TIME_EXPIRED"].includes(
            state?.status || "",
        ) &&
        (state?.revealedQuestions?.length || 0) > 0;

    const timerEnabled = state?.timer?.enabled === true;

    const timerExpired = countdown === 0;

    return (
        <main className="relative flex min-h-screen flex-col overflow-hidden bg-[#071426] text-white">

            {/* Background */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute -left-40 -top-40 h-[500px] w-[500px] rounded-full bg-blue-600/10 blur-[120px]" />

                <div className="absolute -bottom-40 -right-40 h-[500px] w-[500px] rounded-full bg-amber-400/10 blur-[120px]" />
            </div>

            {/* HEADER */}
            <header className="relative z-10 border-b border-white/10 bg-[#0b1c32]/90 px-6 py-4 backdrop-blur-xl md:px-12">

                <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-5">

                    <div className="flex min-w-0 items-center gap-4">

                        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-white p-1.5">
                            <img
                                src="/college-logo.png"
                                alt="College Logo"
                                className="h-full w-full object-contain"
                            />
                        </div>

                        <div>
                            <h1 className="text-lg font-black tracking-wide md:text-2xl">
                                BOOTFETE{" "}
                                <span className="text-amber-400">
                                    2K27
                                </span>
                            </h1>

                            <p className="mt-1 text-[9px] font-bold tracking-[0.25em] text-blue-200/60 md:text-[10px]">
                                COLLEGE SYMPOSIUM · LIVE QUIZ
                            </p>
                        </div>

                    </div>

                    {/* Event information */}
                    <div className="hidden items-center gap-8 lg:flex">

                        <div className="text-center">
                            <p className="text-[9px] font-bold tracking-[0.2em] text-blue-200/40">
                                EVENT
                            </p>

                            <p className="mt-1 text-xs font-bold">
                                BOOTFETE 2K27
                            </p>
                        </div>

                        <div className="h-8 w-px bg-white/10" />

                        <div className="text-center">
                            <p className="text-[9px] font-bold tracking-[0.2em] text-blue-200/40">
                                ROUND
                            </p>

                            <p className="mt-1 text-xs font-bold text-amber-300">
                                {state
                                    ? `ROUND ${state.roundNumber}`
                                    : "WAITING"}
                            </p>
                        </div>

                        <div className="h-8 w-px bg-white/10" />

                        <div className="text-center">
                            <p className="text-[9px] font-bold tracking-[0.2em] text-blue-200/40">
                                DISPLAY
                            </p>

                            <p className="mt-1 flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-300">
                                <Radio size={13} />
                                LIVE
                            </p>
                        </div>

                    </div>

                    {/* Actions */}
                    <div className="flex shrink-0 items-center gap-2">

                        <span
                            className={`flex items-center gap-2 rounded-full border px-3 py-2 text-[9px] font-black tracking-wider ${connected
                                    ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                                    : "border-rose-400/20 bg-rose-400/10 text-rose-300"
                                }`}
                        >
                            {connected ? (
                                <Wifi size={13} />
                            ) : (
                                <WifiOff size={13} />
                            )}

                            <span className="hidden sm:inline">
                                {connected
                                    ? "CONNECTED"
                                    : "RECONNECTING"}
                            </span>
                        </span>

                        <button
                            onClick={fullscreen}
                            className="rounded-xl border border-white/10 bg-white/5 p-2.5 hover:bg-white/10"
                            title="Fullscreen"
                        >
                            <Maximize2 size={17} />
                        </button>

                        <button
                            onClick={logout}
                            className="rounded-xl border border-white/10 bg-white/5 p-2.5 hover:bg-rose-500/20"
                            title="Logout"
                        >
                            <LogOut size={17} />
                        </button>

                    </div>
                </div>
            </header>

            {/* PRESENTATION */}
            <section className="relative z-10 mx-auto flex w-full max-w-[1500px] flex-1 flex-col items-center justify-center px-6 py-10 text-center md:px-12">

                {/* WAITING SCREEN */}
                {!active ? (

                    <div className="flex max-w-2xl flex-col items-center">

                        <div className="mb-7 grid h-24 w-24 place-items-center rounded-3xl border border-amber-300/20 bg-amber-300/10 text-amber-300">
                            <MonitorPlay size={42} />
                        </div>

                        <div className="rounded-full border border-amber-300/20 bg-amber-300/10 px-5 py-2 text-[10px] font-black tracking-[0.25em] text-amber-300">
                            BOOTFETE 2K27 · PROJECTOR
                        </div>

                        <h2 className="mt-7 text-4xl font-black md:text-6xl">
                            {state?.status === "ROUND_COMPLETED"
                                ? "ROUND COMPLETED"
                                : "GET READY!"}
                        </h2>

                        <p className="mt-5 text-sm text-blue-100/50 md:text-base">
                            {error ||
                                "Waiting for the organizer to start the live quiz."}
                        </p>

                        <div className="mt-10 flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-6 py-4">
                            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />

                            <span className="text-xs font-bold tracking-wider text-blue-100/70">
                                WAITING FOR LIVE SESSION
                            </span>
                        </div>

                    </div>

                ) : teamReview ? (

                    /* ==================================
                       FINAL TEAM RESULTS
                    ================================== */

                    <div className="w-full">

                        {/* Team information */}
                        <div className="mb-10 flex flex-wrap items-center justify-center gap-3">

                            <div className="rounded-full border border-amber-300/30 bg-amber-300/10 px-5 py-2 text-xs font-black tracking-[0.2em] text-amber-300">
                                ROUND {String(state.roundNumber).padStart(2, "0")}
                            </div>

                            <div className="flex items-center gap-2 rounded-full border border-blue-300/20 bg-blue-300/10 px-5 py-2 text-xs font-bold text-blue-200">
                                <Users size={14} />
                                {state.team?.name || "CURRENT TEAM"}
                            </div>

                        </div>

                        {/* Results heading */}
                        <div className="mb-12">

                            <div className="mx-auto mb-5 grid h-20 w-20 place-items-center rounded-3xl border border-emerald-300/30 bg-emerald-300/10 text-emerald-300">
                                <Trophy size={38} />
                            </div>

                            <p className="text-xs font-black tracking-[0.3em] text-emerald-300">
                                BOOTFETE 2K27 · FINAL TEAM RESULTS
                            </p>

                            <h2 className="mt-4 text-4xl font-black md:text-6xl">
                                TEAM COMPLETED!
                            </h2>

                            <p className="mt-4 text-blue-100/60">
                                Final results for{" "}
                                {state.team?.name || "the team"}
                            </p>

                            {/* Total score */}
                            <div className="mx-auto mt-8 max-w-md rounded-3xl border border-amber-300/30 bg-amber-300/10 px-8 py-7">

                                <p className="text-xs font-black tracking-[0.25em] text-amber-300/70">
                                    TOTAL TEAM SCORE
                                </p>

                                <h3 className="mt-3 text-6xl font-black text-amber-300">
                                    {state.totalMarks ?? 0}
                                </h3>

                                <p className="mt-2 text-xs font-bold tracking-widest text-blue-100/50">
                                    MARKS
                                </p>

                            </div>

                            <div className="mt-6 inline-flex rounded-full border border-emerald-300/20 bg-emerald-300/10 px-5 py-2 text-sm font-bold text-emerald-300">
                                {state.revealedQuestions?.length || 0} QUESTIONS EVALUATED
                            </div>

                        </div>

                        {/* All evaluated questions */}
                        <div className="grid grid-cols-1 gap-6">

                            {state.revealedQuestions?.map(
                                (question, index) => {

                                    const decisionStyle =
                                        getDecisionStyle(question.decision);

                                    return (
                                        <div
                                            key={question.id}
                                            className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.05] p-6 text-left shadow-xl backdrop-blur-xl md:p-8"
                                        >

                                            {/* Question heading */}
                                            <div className="mb-5 flex flex-wrap items-center justify-between gap-4">

                                                <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-4 py-2 text-xs font-black tracking-wider text-amber-300">
                                                    QUESTION {index + 1}
                                                </span>

                                                <span
                                                    className={`flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-black ${decisionStyle.color} ${decisionStyle.border} ${decisionStyle.background}`}
                                                >
                                                    {decisionStyle.icon}
                                                    {decisionStyle.text}
                                                </span>

                                            </div>

                                            {/* Question text */}
                                            <h3 className="text-xl font-black leading-relaxed md:text-2xl">
                                                {question.questionText || "Question"}
                                            </h3>

                                            {/* Question image */}
                                            {question.questionImageUrl && (
                                                <div className="mt-5 flex justify-center md:justify-start">
                                                    <img
                                                        src={question.questionImageUrl}
                                                        alt={`Question ${index + 1}`}
                                                        className="max-h-64 max-w-full rounded-2xl border border-white/10 object-contain"
                                                    />
                                                </div>
                                            )}

                                            {/* Options */}
                                            {!!question.options?.length && (

                                                <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2">

                                                    {question.options.map((option) => {

                                                        const correct =
                                                            isCorrectOption(
                                                                question.correctAnswer,
                                                                option.key,
                                                            );

                                                        const selected =
                                                            question.selectedOption === option.key;

                                                        let style =
                                                            "border-white/10 bg-white/[0.03]";

                                                        if (correct) {
                                                            style =
                                                                "border-emerald-400/50 bg-emerald-400/10";
                                                        }

                                                        if (selected && !correct) {
                                                            style =
                                                                "border-rose-400/50 bg-rose-400/10";
                                                        }

                                                        if (selected && correct) {
                                                            style =
                                                                "border-emerald-400 bg-emerald-400/20";
                                                        }

                                                        return (
                                                            <div
                                                                key={option.key}
                                                                className={`flex items-center gap-4 rounded-xl border p-4 ${style}`}
                                                            >

                                                                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 text-sm font-black">
                                                                    {option.key}
                                                                </span>

                                                                {option.type === "IMAGE" &&
                                                                    option.imageUrl ? (

                                                                    <img
                                                                        src={option.imageUrl}
                                                                        alt={`Option ${option.key}`}
                                                                        className="max-h-32 max-w-full rounded-lg object-contain"
                                                                    />

                                                                ) : (

                                                                    <span className="font-bold">
                                                                        {option.text || "Option"}
                                                                    </span>

                                                                )}

                                                                <div className="ml-auto flex shrink-0 flex-col items-end gap-1">

                                                                    {selected && (
                                                                        <span className="text-right text-[10px] font-black text-blue-300">
                                                                            TEAM SELECTED
                                                                        </span>
                                                                    )}

                                                                    {correct && (
                                                                        <span className="text-right text-[10px] font-black text-emerald-300">
                                                                            CORRECT
                                                                        </span>
                                                                    )}

                                                                </div>

                                                            </div>
                                                        );
                                                    })}

                                                </div>
                                            )}

                                            {/* Answer summary */}
                                            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">

                                                <div className="rounded-2xl border border-blue-300/30 bg-blue-300/10 p-5">

                                                    <p className="mb-2 text-[10px] font-black tracking-[0.2em] text-blue-300/70">
                                                        TEAM SELECTED
                                                    </p>

                                                    <p className="text-xl font-black text-blue-300">
                                                        {question.selectedOption || "NOT ANSWERED"}
                                                    </p>

                                                </div>

                                                <div className="rounded-2xl border border-emerald-300/30 bg-emerald-300/10 p-5">

                                                    <p className="mb-2 text-[10px] font-black tracking-[0.2em] text-emerald-300/70">
                                                        CORRECT ANSWER
                                                    </p>

                                                    <p className="text-xl font-black text-emerald-300">
                                                        {question.correctAnswer || "ANSWER NOT AVAILABLE"}
                                                    </p>

                                                </div>

                                            </div>

                                            {/* Marks and decision */}
                                            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-5">

                                                <div>
                                                    <p className="text-[10px] font-black tracking-[0.2em] text-blue-100/40">
                                                        EVALUATION RESULT
                                                    </p>

                                                    <p className={`mt-2 text-xl font-black ${decisionStyle.color}`}>
                                                        {decisionStyle.text}
                                                    </p>
                                                </div>

                                                <div className="text-right">
                                                    <p className="text-[10px] font-black tracking-[0.2em] text-blue-100/40">
                                                        MARKS AWARDED
                                                    </p>

                                                    <p className="mt-2 text-2xl font-black text-amber-300">
                                                        {(question.marksAwarded ?? 0) > 0
                                                            ? "+"
                                                            : ""}
                                                        {question.marksAwarded ?? 0}
                                                    </p>
                                                </div>

                                            </div>

                                            {/* Explanation */}
                                            {question.explanation && (
                                                <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">

                                                    <p className="mb-2 text-[10px] font-black tracking-[0.2em] text-blue-200/50">
                                                        EXPLANATION
                                                    </p>

                                                    <p className="text-sm leading-relaxed text-blue-100/70">
                                                        {question.explanation}
                                                    </p>

                                                </div>
                                            )}

                                        </div>
                                    );
                                },
                            )}

                        </div>

                        {/* Completion footer */}
                        <div className="mt-10 rounded-2xl border border-emerald-300/20 bg-emerald-300/10 px-6 py-7 text-center">

                            <h3 className="text-2xl font-black text-emerald-300">
                                TEAM SESSION COMPLETED
                            </h3>

                            <p className="mt-2 text-sm text-blue-100/60">
                                All evaluated answers and final marks have been displayed.
                            </p>

                        </div>

                    </div>

                ) : (

                    /* ==================================
                       NORMAL LIVE QUESTION SCREEN
                    ================================== */

                    <div className="w-full">

                        {/* Round and team */}
                        <div className="flex flex-wrap items-center justify-center gap-3">

                            <div className="rounded-full border border-amber-300/30 bg-amber-300/10 px-5 py-2 text-xs font-black tracking-[0.2em] text-amber-300">
                                ROUND{" "}
                                {String(state.roundNumber).padStart(2, "0")}
                            </div>

                            <div className="flex items-center gap-2 rounded-full border border-blue-300/20 bg-blue-300/10 px-5 py-2 text-xs font-bold text-blue-200">
                                <Users size={14} />
                                {state.team?.name || "CURRENT TEAM"}
                            </div>

                        </div>

                        {/* TIMER */}
                        {timerEnabled && countdown !== null && (

                            <div className="mx-auto mt-8 flex flex-col items-center">

                                <div
                                    className={`flex items-center gap-4 rounded-2xl border px-8 py-5 transition-colors ${timerExpired
                                            ? "border-rose-400/40 bg-rose-500/10 text-rose-300"
                                            : state.status === "PAUSED"
                                                ? "border-amber-300/30 bg-amber-300/10 text-amber-300"
                                                : "border-emerald-300/30 bg-emerald-300/10 text-emerald-300"
                                        }`}
                                >

                                    <Clock3 size={34} />

                                    <span className="text-5xl font-black tabular-nums tracking-wider md:text-6xl">
                                        {formatTime(countdown)}
                                    </span>

                                </div>

                                <div className="mt-4 flex flex-wrap justify-center gap-4 text-xs font-bold tracking-wider text-blue-100/60">

                                    <span>
                                        TOTAL TIME:{" "}
                                        {formatTime(
                                            state.timer!.durationSeconds,
                                        )}
                                    </span>

                                    <span>·</span>

                                    <span>
                                        REMAINING:{" "}
                                        {formatTime(countdown)}
                                    </span>

                                    <span>·</span>

                                    <span>
                                        {state.timer?.scope === "TEAM"
                                            ? "TEAM TIMER"
                                            : "QUESTION TIMER"}
                                    </span>

                                </div>

                                {state.status === "PAUSED" && (
                                    <p className="mt-3 text-sm font-black tracking-widest text-amber-300">
                                        TIMER PAUSED
                                    </p>
                                )}

                                {timerExpired && (
                                    <p className="mt-3 text-sm font-black tracking-widest text-rose-300">
                                        TIME COMPLETED
                                    </p>
                                )}

                            </div>
                        )}

                        {/* Question */}
                        <div className="mx-auto mt-10 max-w-6xl">

                            <div className="mb-5 text-xs font-black tracking-[0.3em] text-amber-300/70">
                                QUESTION {state.questionIndex + 1}
                            </div>

                            <h2 className="text-3xl font-black leading-tight tracking-tight md:text-5xl lg:text-6xl">
                                {state.question?.questionText || "Question"}
                            </h2>

                            {state.question?.questionImageUrl && (
                                <div className="mt-8 flex justify-center">

                                    <img
                                        src={state.question.questionImageUrl}
                                        alt="Question"
                                        className="max-h-[35vh] max-w-full rounded-2xl border border-white/10 bg-white/5 object-contain p-2 shadow-2xl"
                                    />

                                </div>
                            )}

                        </div>

                        {/* Options */}
                        {!!state.question?.options?.length && (

                            <div className="mx-auto mt-10 grid w-full max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2">

                                {state.question.options.map((option) => (

                                    <div
                                        key={option.key}
                                        className="flex min-h-20 items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.06] px-6 py-5 text-left shadow-lg backdrop-blur-md"
                                    >

                                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-300 text-lg font-black text-[#071426]">
                                            {option.key}
                                        </span>

                                        {option.type === "IMAGE" &&
                                            option.imageUrl ? (

                                            <img
                                                src={option.imageUrl}
                                                alt={`Option ${option.key}`}
                                                className="max-h-36 max-w-full rounded-lg object-contain"
                                            />

                                        ) : (

                                            <span className="text-lg font-bold md:text-xl">
                                                {option.text || "Option"}
                                            </span>

                                        )}

                                    </div>

                                ))}

                            </div>

                        )}

                        {/* Individual answer reveal */}
                        {state.answerRevealed && (

                            <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-emerald-300/30 bg-emerald-300/10 px-8 py-6">

                                <p className="mb-2 text-[10px] font-black tracking-[0.25em] text-emerald-300/70">
                                    CORRECT ANSWER
                                </p>

                                <p className="text-2xl font-black text-emerald-300 md:text-4xl">
                                    {state.question?.correctAnswer || "REVEALED"}
                                </p>

                            </div>

                        )}

                        {/* Session status */}
                        <div className="mt-10 text-[10px] font-bold tracking-[0.2em] text-blue-100/40">
                            {state.status.replaceAll("_", " ")}
                        </div>

                    </div>

                )}

            </section>

            {/* FOOTER */}
            <footer className="relative z-10 border-t border-white/10 bg-[#0b1c32]/70 px-6 py-4 md:px-12">

                <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4">

                    <div className="flex items-center gap-2 text-[9px] font-bold tracking-[0.15em] text-blue-100/40">
                        <GraduationCap size={15} />
                        BOOTFETE 2K27 · LIVE QUIZ EVENT
                    </div>

                    <div className="text-right text-[9px] font-bold tracking-wider text-blue-100/30">
                        PROJECTOR DISPLAY ·{" "}
                        {eventId.slice(-6).toUpperCase()}
                    </div>

                </div>

            </footer>

        </main>
    );
}