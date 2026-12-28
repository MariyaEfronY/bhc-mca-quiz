"use client";

import { use, useEffect, useState } from "react";
import { Maximize2, MonitorPlay, Wifi, WifiOff, LogOut } from "lucide-react";


type State = {
    roundNumber: number;
    status: string;
    questionIndex: number;
    answerRevealed: boolean;
    remainingSeconds?: number;
    team?: { name: string; code: string };
    question?: {
        questionText?: string;
        questionImageUrl?: string | null;
        correctAnswer?: string;
        questionType: string;
        options: {
            key: string;
            type: string;
            text?: string;
            imageUrl?: string | null;
        }[];
    };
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

    useEffect(() => {
        let alive = true;

        const load = async () => {
            try {
                const response = await fetch(
                    `/api/projector/state/${eventId}`,
                    { cache: "no-store" }
                );

                if (response.status === 401 || response.status === 403) {
                    window.location.href = "/projector/login";
                    return;
                }

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.error || "Unable to load projector state");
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
                        err instanceof Error ? err.message : "Connection lost"
                    );
                }
            }
        };

        void load();

        // Refresh projector state every 2 seconds.
        const interval = window.setInterval(() => {
            void load();
        }, 2000);

        return () => {
            alive = false;
            window.clearInterval(interval);
        };
    }, [eventId]);

    async function logout() {
        await fetch("/api/projector/logout", { method: "POST" });
        window.location.href = "/projector/login";
    }

    function fullscreen() {
        document.documentElement.requestFullscreen?.();
    }

    const active =
        state &&
        ["RUNNING", "PAUSED", "ANSWERED", "REVEALED"].includes(
            state.status
        );

    return (
        <main className="projector-bg flex min-h-screen flex-col overflow-hidden px-6 py-7 text-white md:px-14 md:py-9">
            <header className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="grid h-11 w-11 place-items-center rounded-2xl bg-blue-500">
                        <MonitorPlay />
                    </div>

                    <div>
                        <div className="text-sm font-black tracking-widest">
                            QUIZFLOW<span className="text-amber-300">.</span>
                        </div>
                        <div className="text-[9px] tracking-[.22em] text-blue-100/45">
                            LIVE EVENT PRESENTATION
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    <span
                        className={`flex items-center gap-2 rounded-full border px-3 py-2 text-[10px] font-bold ${connected
                            ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200"
                            : "border-rose-300/20 bg-rose-300/10 text-rose-200"
                            }`}
                    >
                        {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
                        {connected ? "CONNECTED" : "RECONNECTING"}
                    </span>

                    <button
                        onClick={fullscreen}
                        className="rounded-xl border border-white/15 p-2.5 text-blue-100/70 hover:bg-white/10"
                        title="Fullscreen"
                    >
                        <Maximize2 size={16} />
                    </button>

                    <button
                        onClick={logout}
                        className="rounded-xl border border-white/15 p-2.5 text-blue-100/70 hover:bg-white/10"
                        title="Sign out"
                    >
                        <LogOut size={16} />
                    </button>
                </div>
            </header>

            <section className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center py-12 text-center">
                {!active ? (
                    <>
                        <div className="mb-6 rounded-full border border-amber-300/25 bg-amber-300/10 px-4 py-2 text-[10px] font-black tracking-[.22em] text-amber-200">
                            PROJECTOR DISPLAY
                        </div>

                        <h1 className="text-4xl font-black md:text-6xl">
                            {state?.status === "ROUND_COMPLETED"
                                ? "Round completed"
                                : "Waiting for the organizer"}
                        </h1>

                        <p className="mt-4 text-sm text-blue-100/50">
                            {error ||
                                "The next question will appear here when it is published."}
                        </p>
                    </>
                ) : (
                    <>
                        <div className="rounded-full border border-amber-300/30 bg-amber-300/10 px-5 py-2 text-xs font-black tracking-[.2em] text-amber-200">
                            ROUND {String(state.roundNumber).padStart(2, "0")}
                        </div>

                        <div className="mt-7 text-sm font-black tracking-[.2em] text-blue-200">
                            {state.team?.name || "CURRENT TEAM"}
                        </div>

                        <h1 className="mt-6 max-w-5xl text-3xl font-black leading-tight md:text-6xl">
                            {state.question?.questionText || "Question"}
                        </h1>

                        {state.question?.questionImageUrl && (
                            <img
                                src={state.question.questionImageUrl}
                                alt="Question"
                                className="mx-auto mt-7 max-h-[38vh] rounded-2xl object-contain"
                            />
                        )}

                        {!!state.question?.options?.length && (
                            <div className="mt-10 grid w-full max-w-4xl grid-cols-1 gap-4 sm:grid-cols-2">
                                {state.question.options.map((option) => (
                                    <div
                                        key={option.key}
                                        className="rounded-2xl border border-white/15 bg-white/[.07] px-6 py-5 text-left text-lg font-bold"
                                    >
                                        <span className="mr-4 text-sm font-black text-amber-300">
                                            {option.key}
                                        </span>

                                        {option.type === "IMAGE" && option.imageUrl ? (
                                            <img
                                                src={option.imageUrl}
                                                alt={`Option ${option.key}`}
                                                className="mx-auto max-h-48 rounded-lg object-contain"
                                            />
                                        ) : (
                                            option.text || "Option"
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}

                        {state.status === "PAUSED" && (
                            <div className="mt-8 rounded-full bg-amber-300 px-5 py-2 text-xs font-black text-slate-900">
                                SESSION PAUSED
                            </div>
                        )}

                        {state.answerRevealed && (
                            <div className="mt-9 rounded-2xl border border-emerald-300/30 bg-emerald-300/10 px-8 py-5 text-xl font-black text-emerald-200">
                                Correct answer: {state.question?.correctAnswer || "Revealed"}
                            </div>
                        )}

                        <div className="mt-10 text-[10px] font-bold tracking-[.2em] text-blue-100/45">
                            QUESTION {state.questionIndex + 1} ·{" "}
                            {state.status.replace("_", " ")}
                        </div>
                    </>
                )}
            </section>

            <footer className="flex items-center justify-between text-[10px] tracking-widest text-blue-100/35">
                <span>QUIZFLOW LIVE PRESENTATION</span>
                <span>
                    DISPLAY ACCESS · EVENT {eventId.slice(-6).toUpperCase()}
                </span>
            </footer>
        </main>
    );
}