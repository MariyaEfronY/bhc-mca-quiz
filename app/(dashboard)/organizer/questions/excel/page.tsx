
"use client";

import { useEffect, useRef, useState } from "react";
import {
    FileSpreadsheet,
    Upload,
    Download,
    CheckCircle2,
    AlertCircle,
    Trash2,
    Edit3,
    X,
    Check,
    Loader2,
    RefreshCw,
} from "lucide-react";

type Question = {
    row: number;
    question: string;
    questionType: "TEXT" | "MCQ";
    options: string[];
    correctAnswer: string;
    explanation: string;
    errors: string[];
};

type EventItem = {
    _id: string;
    name: string;
    status?: string;
};

export default function ExcelQuestions() {
    const fileInput = useRef<HTMLInputElement>(null);

    const [events, setEvents] = useState<EventItem[]>([]);
    const [eventId, setEventId] = useState("");
    const [roundNumber, setRoundNumber] = useState("1");

    const [file, setFile] = useState<File | null>(null);
    const [questions, setQuestions] = useState<Question[]>([]);

    const [loadingEvents, setLoadingEvents] = useState(true);
    const [loading, setLoading] = useState(false);
    const [importing, setImporting] = useState(false);

    const [editingIndex, setEditingIndex] = useState<number | null>(null);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        loadEvents();
    }, []);

    async function loadEvents() {
        try {
            setLoadingEvents(true);

            const response = await fetch("/api/events", {
                cache: "no-store",
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "Unable to load events.");
            }

            setEvents(data.events || []);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoadingEvents(false);
        }
    }

    function resetReview() {
        setQuestions([]);
        setMessage("");
        setError("");
        setEditingIndex(null);
    }

    function handleFileChange(selected: File | null) {
        setFile(selected);
        resetReview();
    }

    async function reviewWorkbook() {
        if (!file || !eventId) {
            setError("Select an event and workbook first.");
            return;
        }

        setLoading(true);
        resetReview();

        try {
            const formData = new FormData();

            formData.append("file", file);
            formData.append("eventId", eventId);
            formData.append("roundNumber", roundNumber);

            const response = await fetch(
                "/api/questions/excel/validate",
                {
                    method: "POST",
                    body: formData,
                },
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "Workbook validation failed.");
            }

            setQuestions(data.preview || []);

            setMessage(
                `${data.total} questions found. Review the questions before importing.`,
            );
        } catch (err: any) {
            setError(err.message || "Unable to review workbook.");
        } finally {
            setLoading(false);
        }
    }

    function updateQuestion(
        index: number,
        field: keyof Question,
        value: any,
    ) {
        setQuestions((previous) =>
            previous.map((question, i) => {
                if (i !== index) return question;

                return {
                    ...question,
                    [field]: value,
                    errors: [],
                };
            }),
        );
    }

    function updateOption(
        index: number,
        optionIndex: number,
        value: string,
    ) {
        setQuestions((previous) =>
            previous.map((question, i) => {
                if (i !== index) return question;

                const options = [...question.options];
                options[optionIndex] = value;

                return {
                    ...question,
                    options,
                    errors: [],
                };
            }),
        );
    }

    function removeQuestion(index: number) {
        setQuestions((previous) =>
            previous.filter((_, i) => i !== index),
        );

        setEditingIndex(null);
    }

    function validateQuestion(question: Question): string[] {
        const errors: string[] = [];

        if (!question.question.trim()) {
            errors.push("Question is required.");
        }

        if (!["TEXT", "MCQ"].includes(question.questionType)) {
            errors.push("Invalid question type.");
        }

        if (question.questionType === "MCQ") {
            if (question.options.length !== 4) {
                errors.push("MCQ must have four options.");
            } else if (question.options.some((option) => !option.trim())) {
                errors.push("All four options are required.");
            }

            if (!["A", "B", "C", "D"].includes(
                question.correctAnswer.trim().toUpperCase(),
            )) {
                errors.push("Correct answer must be A, B, C or D.");
            }
        }

        if (
            question.questionType === "TEXT" &&
            !question.correctAnswer.trim()
        ) {
            errors.push("Correct answer is required.");
        }

        return errors;
    }

    const reviewedQuestions = questions.map((question) => ({
        ...question,
        errors: validateQuestion(question),
    }));

    const validQuestions = reviewedQuestions.filter(
        (question) => question.errors.length === 0,
    );

    const invalidQuestions = reviewedQuestions.filter(
        (question) => question.errors.length > 0,
    );

    const mcqCount = questions.filter(
        (question) => question.questionType === "MCQ",
    ).length;

    const textCount = questions.filter(
        (question) => question.questionType === "TEXT",
    ).length;

    async function importQuestions() {
        if (!validQuestions.length || !eventId) {
            setError("No valid questions available.");
            return;
        }

        const confirmed = window.confirm(
            `Import ${validQuestions.length} questions into Round ${roundNumber}?`,
        );

        if (!confirmed) return;

        setImporting(true);
        setError("");
        setMessage("");

        try {
            const response = await fetch(
                "/api/questions/excel/import",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        eventId,
                        roundNumber: Number(roundNumber),
                        questions: validQuestions.map((question) => ({
                            question: question.question.trim(),
                            questionType: question.questionType,
                            options: question.options,
                            correctAnswer: question.correctAnswer.trim(),
                            explanation: question.explanation.trim(),
                        })),
                    }),
                },
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "Import failed.");
            }

            setMessage(
                `Successfully imported ${data.imported} questions into Round ${roundNumber}.`,
            );

            setQuestions([]);
            setFile(null);
            setEditingIndex(null);

            if (fileInput.current) {
                fileInput.current.value = "";
            }
        } catch (err: any) {
            setError(err.message || "Question import failed.");
        } finally {
            setImporting(false);
        }
    }

    function downloadTemplate() {
        const headers = [
            "question",
            "questionType",
            "optionA",
            "optionB",
            "optionC",
            "optionD",
            "correctAnswer",
            "explanation",
        ];

        const blob = new Blob(
            [headers.join(",") + "\n"],
            { type: "text/csv;charset=utf-8;" },
        );

        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");

        anchor.href = url;
        anchor.download = "quizflow-question-template.csv";
        anchor.click();

        URL.revokeObjectURL(url);
    }

    return (
        <div className="mx-auto max-w-7xl space-y-6 pb-12">

            {/* Header */}
            <div>
                <div className="text-[10px] font-black tracking-[.18em] text-electric">
                    QUESTION BANK / EXCEL
                </div>

                <h1 className="mt-2 text-3xl font-black text-ink">
                    Excel question manager
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                    Upload, review, edit and import questions.
                </p>
            </div>

            {/* Upload section */}
            <section className="card p-6">

                <div className="flex items-center gap-3">
                    <div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                        <FileSpreadsheet />
                    </div>

                    <div>
                        <h2 className="text-sm font-black">
                            Upload question workbook
                        </h2>

                        <p className="text-xs text-slate-400">
                            XLSX or CSV · Maximum 5 MB
                        </p>
                    </div>
                </div>

                <div className="mt-6 grid gap-4 sm:grid-cols-2">

                    <label className="text-xs font-bold text-slate-600">
                        Event

                        <select
                            className="input mt-2"
                            value={eventId}
                            onChange={(e) => {
                                setEventId(e.target.value);
                                resetReview();
                            }}
                            disabled={loadingEvents}
                        >
                            <option value="">
                                {loadingEvents ? "Loading events..." : "Select event"}
                            </option>

                            {events.map((event) => (
                                <option key={event._id} value={event._id}>
                                    {event.name}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label className="text-xs font-bold text-slate-600">
                        Round

                        <select
                            className="input mt-2"
                            value={roundNumber}
                            onChange={(e) => {
                                setRoundNumber(e.target.value);
                                resetReview();
                            }}
                        >
                            <option value="1">Round 1</option>
                            <option value="2">Round 2</option>
                            <option value="3">Round 3</option>
                        </select>
                    </label>

                </div>

                <label className="mt-6 flex min-h-[190px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50/40 p-6 text-center hover:border-electric hover:bg-blue-50">

                    <Upload size={30} className="text-electric" />

                    <div className="mt-3 text-sm font-extrabold text-ink">
                        {file ? file.name : "Drop your workbook here"}
                    </div>

                    <div className="mt-1 text-xs text-slate-400">
                        Click to browse · XLSX or CSV
                    </div>

                    <input
                        ref={fileInput}
                        type="file"
                        accept=".xlsx,.xlsm,.csv"
                        className="hidden"
                        onChange={(e) =>
                            handleFileChange(e.target.files?.[0] || null)
                        }
                    />

                </label>

                <div className="mt-5 flex flex-wrap justify-between gap-3">

                    <button
                        type="button"
                        onClick={downloadTemplate}
                        className="text-xs font-bold text-electric"
                    >
                        <Download size={14} className="mr-1 inline" />
                        Download template
                    </button>

                    <button
                        type="button"
                        onClick={reviewWorkbook}
                        disabled={!file || !eventId || loading || importing}
                        className="btn-primary disabled:opacity-40"
                    >
                        {loading ? (
                            <>
                                <Loader2 size={15} className="mr-2 inline animate-spin" />
                                Reviewing workbook...
                            </>
                        ) : (
                            "Review workbook"
                        )}
                    </button>

                </div>
            </section>

            {/* Messages */}
            {message && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                    <CheckCircle2 size={17} className="mr-2 inline" />
                    {message}
                </div>
            )}

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    <AlertCircle size={17} className="mr-2 inline" />
                    {error}
                </div>
            )}

            {/* Review section */}
            {questions.length > 0 && (
                <section className="card overflow-hidden">

                    <div className="border-b border-slate-100 p-6">

                        <div className="flex flex-wrap items-center justify-between gap-3">

                            <div>
                                <h2 className="text-xl font-black text-ink">
                                    Question review
                                </h2>

                                <p className="mt-1 text-xs text-slate-400">
                                    Review and correct your questions before importing.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={resetReview}
                                className="text-xs font-bold text-slate-400 hover:text-red-500"
                            >
                                <X size={15} className="mr-1 inline" />
                                Close review
                            </button>

                        </div>

                        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">

                            <Stat label="Total questions" value={questions.length} />

                            <Stat label="MCQ questions" value={mcqCount} />

                            <Stat label="Text questions" value={textCount} />

                            <Stat
                                label="Valid questions"
                                value={validQuestions.length}
                                color="green"
                            />

                            <Stat
                                label="Invalid questions"
                                value={invalidQuestions.length}
                                color="red"
                            />

                        </div>
                    </div>

                    {/* Question list */}
                    <div className="divide-y divide-slate-100">

                        {reviewedQuestions.map((question, index) => (

                            <div key={`${question.row}-${index}`} className="p-5">

                                <div className="flex flex-wrap items-start justify-between gap-3">

                                    <div className="flex items-center gap-3">

                                        <div className="grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-xs font-black text-blue-600">
                                            {index + 1}
                                        </div>

                                        <div>

                                            <span className="text-xs font-black text-ink">
                                                {question.questionType}
                                            </span>

                                            {question.errors.length === 0 ? (
                                                <span className="ml-2 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">
                                                    <CheckCircle2 size={11} className="mr-1 inline" />
                                                    Valid
                                                </span>
                                            ) : (
                                                <span className="ml-2 rounded-full bg-red-50 px-2 py-1 text-[10px] font-bold text-red-700">
                                                    <AlertCircle size={11} className="mr-1 inline" />
                                                    Invalid
                                                </span>
                                            )}

                                            <p className="mt-1 text-[10px] text-slate-400">
                                                Excel row: {question.row}
                                            </p>

                                        </div>
                                    </div>

                                    <div className="flex gap-2">

                                        <button
                                            type="button"
                                            onClick={() =>
                                                setEditingIndex(
                                                    editingIndex === index ? null : index,
                                                )
                                            }
                                            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:text-electric"
                                        >
                                            <Edit3 size={15} />
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => removeQuestion(index)}
                                            className="rounded-lg border border-slate-200 p-2 text-red-500 hover:bg-red-50"
                                        >
                                            <Trash2 size={15} />
                                        </button>

                                    </div>
                                </div>

                                {editingIndex === index ? (

                                    <div className="mt-5 space-y-3">

                                        <input
                                            className="input"
                                            value={question.question}
                                            placeholder="Question"
                                            onChange={(e) =>
                                                updateQuestion(index, "question", e.target.value)
                                            }
                                        />

                                        <select
                                            className="input"
                                            value={question.questionType}
                                            onChange={(e) =>
                                                updateQuestion(
                                                    index,
                                                    "questionType",
                                                    e.target.value,
                                                )
                                            }
                                        >
                                            <option value="MCQ">MCQ</option>
                                            <option value="TEXT">TEXT</option>
                                        </select>

                                        {question.questionType === "MCQ" &&
                                            question.options.map((option, optionIndex) => (
                                                <input
                                                    key={optionIndex}
                                                    className="input"
                                                    value={option}
                                                    placeholder={`Option ${String.fromCharCode(65 + optionIndex)}`}
                                                    onChange={(e) =>
                                                        updateOption(
                                                            index,
                                                            optionIndex,
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            ))}

                                        <input
                                            className="input"
                                            value={question.correctAnswer}
                                            placeholder="Correct answer"
                                            onChange={(e) =>
                                                updateQuestion(
                                                    index,
                                                    "correctAnswer",
                                                    e.target.value,
                                                )
                                            }
                                        />

                                        <textarea
                                            className="input min-h-20"
                                            value={question.explanation}
                                            placeholder="Explanation"
                                            onChange={(e) =>
                                                updateQuestion(
                                                    index,
                                                    "explanation",
                                                    e.target.value,
                                                )
                                            }
                                        />

                                        <button
                                            type="button"
                                            onClick={() => setEditingIndex(null)}
                                            className="btn-primary"
                                        >
                                            <Check size={15} className="mr-1 inline" />
                                            Save changes
                                        </button>

                                    </div>

                                ) : (

                                    <div className="mt-4">

                                        <p className="text-sm font-bold text-ink">
                                            {question.question}
                                        </p>

                                        {question.questionType === "MCQ" && (
                                            <div className="mt-3 grid gap-2 sm:grid-cols-2">

                                                {question.options.map((option, optionIndex) => (
                                                    <div
                                                        key={optionIndex}
                                                        className={`rounded-lg border p-3 text-xs ${question.correctAnswer.toUpperCase() ===
                                                                String.fromCharCode(65 + optionIndex)
                                                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                                                : "border-slate-100 bg-slate-50 text-slate-600"
                                                            }`}
                                                    >
                                                        <strong>
                                                            {String.fromCharCode(65 + optionIndex)}.
                                                        </strong>{" "}
                                                        {option}
                                                    </div>
                                                ))}

                                            </div>
                                        )}

                                        <p className="mt-3 text-xs text-emerald-700">
                                            Correct answer: {question.correctAnswer}
                                        </p>

                                        {question.explanation && (
                                            <p className="mt-2 text-xs text-slate-500">
                                                Explanation: {question.explanation}
                                            </p>
                                        )}

                                        {question.errors.length > 0 && (
                                            <div className="mt-3 rounded-lg bg-red-50 p-3">
                                                {question.errors.map((issue, issueIndex) => (
                                                    <p
                                                        key={issueIndex}
                                                        className="text-xs text-red-700"
                                                    >
                                                        • {issue}
                                                    </p>
                                                ))}
                                            </div>
                                        )}

                                    </div>
                                )}

                            </div>
                        ))}

                    </div>

                    {/* Import footer */}
                    <div className="border-t border-slate-100 bg-slate-50 p-6">

                        <div className="flex flex-wrap items-center justify-between gap-4">

                            <div>
                                <p className="text-sm font-black text-ink">
                                    {validQuestions.length} valid questions ready
                                </p>

                                <p className="mt-1 text-xs text-slate-400">
                                    {invalidQuestions.length} invalid questions excluded.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={importQuestions}
                                disabled={
                                    validQuestions.length === 0 ||
                                    importing ||
                                    loading
                                }
                                className="btn-primary disabled:opacity-40"
                            >
                                {importing ? (
                                    <>
                                        <Loader2 size={15} className="mr-2 inline animate-spin" />
                                        Importing...
                                    </>
                                ) : (
                                    <>
                                        <Upload size={15} className="mr-2 inline" />
                                        Import {validQuestions.length} Questions
                                    </>
                                )}
                            </button>

                        </div>

                    </div>

                </section>
            )}

            {/* Configuration note */}
            <div className="rounded-xl border border-amber-100 bg-amber-50 p-5">

                <div className="flex items-center gap-2 text-xs font-black text-amber-800">
                    <AlertCircle size={16} />
                    Keep configuration separate
                </div>

                <p className="mt-2 text-xs leading-5 text-amber-800/80">
                    Marks, negative marks, timer values and team assignments
                    are controlled by the saved Round Configuration.
                    They are never imported from Excel.
                </p>

            </div>

        </div>
    );
}

function Stat({
    label,
    value,
    color = "blue",
}: {
    label: string;
    value: number;
    color?: string;
}) {
    const colors: Record<string, string> = {
        blue: "bg-blue-50 text-blue-700",
        green: "bg-emerald-50 text-emerald-700",
        red: "bg-red-50 text-red-700",
    };

    return (
        <div className={`rounded-xl p-4 ${colors[color] || colors.blue}`}>
            <p className="text-2xl font-black">{value}</p>
            <p className="mt-1 text-[10px] font-bold">{label}</p>
        </div>
    );
}