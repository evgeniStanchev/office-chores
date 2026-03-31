import React, { useState, useEffect, useCallback, useRef } from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Member {
    id: string;
    name: string;
    color: string;
}

interface Chore {
    id: string;
    name: string;
    assigneeId: string;
    startDate: string;       // "YYYY-MM-DD"
    recurrence: "none" | "weekly";
    note: string;
    done: Record<string, boolean>;  // date string → true
    reminderTime?: string;  // "HH:MM" local time, optional
}

interface DayEntry {
    chore: Chore;
    member: Member | null;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const COLORS = [
    "#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
    "#ec4899", "#06b6d4", "#84cc16", "#f97316", "#6366f1",
    "#14b8a6", "#a855f7", "#e11d48", "#0ea5e9", "#d97706",
];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

const DEFAULT_MEMBERS: Member[] = [
    { id: "m1", name: "Alex Kim", color: COLORS[0] },
    { id: "m2", name: "Sam Torres", color: COLORS[1] },
    { id: "m3", name: "Jordan Lee", color: COLORS[2] },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function genId(): string { return Math.random().toString(36).slice(2, 10); }
function todayStr(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dateStr(y: number, m: number, d: number): string {
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function parseDate(s: string): Date {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
}
function addWeeks(s: string, n: number): string {
    const dt = parseDate(s);
    dt.setDate(dt.getDate() + n * 7);
    return dt.toISOString().slice(0, 10);
}
function initials(name: string): string {
    return name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
}

function load<T>(key: string, def: T): T {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; }
    catch { return def; }
}
function save<T>(key: string, val: T): void {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { }
}

/** Returns all dates (YYYY-MM-DD) in [year, month] at which the chore fires */
function expandChore(chore: Chore, year: number, month: number): string[] {
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const dates: string[] = [];

    if (chore.recurrence === "none") {
        const d = parseDate(chore.startDate);
        if (d.getFullYear() === year && d.getMonth() === month)
            dates.push(chore.startDate);
    } else if (chore.recurrence === "weekly") {
        const start = parseDate(chore.startDate);
        if (start > lastDay) return [];
        let cur = chore.startDate;
        while (parseDate(cur) <= lastDay) {
            const d = parseDate(cur);
            if (d >= firstDay && d <= lastDay) dates.push(cur);
            cur = addWeeks(cur, 1);
        }
    }
    return dates;
}

/** All dates a chore fires across ALL time (up to now) */
function allFiredDates(chore: Chore): string[] {
    const today = new Date();
    const start = parseDate(chore.startDate);
    const dates: string[] = [];

    if (chore.recurrence === "none") {
        if (start <= today) dates.push(chore.startDate);
    } else {
        let cur = chore.startDate;
        while (parseDate(cur) <= today) {
            dates.push(cur);
            cur = addWeeks(cur, 1);
        }
    }
    return dates;
}

// ─── Notification helpers ─────────────────────────────────────────────────────

async function requestNotificationPermission(): Promise<NotificationPermission> {
    if (!("Notification" in window)) return "denied";
    if (Notification.permission === "granted") return "granted";
    return Notification.requestPermission();
}

function scheduleReminders(chores: Chore[], memberMap: Record<string, Member>): void {
    // We use a simple approach: on each page load / chore change we check
    // if today has any chores with a reminderTime, and fire a delayed Notification.
    if (Notification.permission !== "granted") return;
    const todayS = todayStr();
    const now = new Date();

    chores.forEach(chore => {
        if (!chore.reminderTime) return;
        const firedToday = expandChore(chore, now.getFullYear(), now.getMonth())
            .includes(todayS);
        if (!firedToday) return;
        if (chore.done?.[todayS]) return; // already done

        const [hh, mm] = chore.reminderTime.split(":").map(Number);
        const fireAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
        const ms = fireAt.getTime() - now.getTime();
        if (ms < 0) return; // already past

        setTimeout(() => {
            if (chore.done?.[todayS]) return;
            const member = memberMap[chore.assigneeId];
            new Notification(`Chore reminder: ${chore.name}`, {
                body: member ? `Assigned to ${member.name}` : "Unassigned",
                icon: "/favicon.ico",
            });
        }, ms);
    });
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const Avatar: React.FC<{ member: Member; size?: number }> = ({ member, size = 24 }) => (
    <div style={{
        width: size, height: size, borderRadius: "50%", background: member.color,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: size * 0.38, fontWeight: 500, color: "#fff", flexShrink: 0,
    }}>
        {initials(member.name)}
    </div>
);

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> =
    ({ title, onClose, children }) => (
        <div style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)",
            display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000
        }}>
            <div style={{
                background: "var(--color-background-primary,#fff)", borderRadius: 12,
                width: "min(500px,95vw)", maxHeight: "90vh", overflowY: "auto",
                border: "0.5px solid var(--color-border-tertiary,#e5e7eb)"
            }}>
                <div style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    padding: "1rem 1.25rem", borderBottom: "0.5px solid var(--color-border-tertiary,#e5e7eb)"
                }}>
                    <span style={{ fontWeight: 500, fontSize: 15 }}>{title}</span>
                    <button onClick={onClose} style={{
                        background: "none", border: "none",
                        fontSize: 18, color: "var(--color-text-secondary)", lineHeight: 1,
                        padding: "2px 6px", cursor: "pointer"
                    }}>×</button>
                </div>
                <div style={{ padding: "1.25rem" }}>{children}</div>
            </div>
        </div>
    );

// ─── Chore modal ──────────────────────────────────────────────────────────────

interface ChoreModalProps {
    chore?: Chore;
    members: Member[];
    notifPermission: NotificationPermission;
    onSave: (c: Chore) => void;
    onClose: () => void;
}

const ChoreModal: React.FC<ChoreModalProps> = ({ chore, members, notifPermission, onSave, onClose }) => {
    const [name, setName] = useState(chore?.name ?? "");
    const [assigneeId, setAssigneeId] = useState(chore?.assigneeId ?? "");
    const [startDate, setStartDate] = useState(chore?.startDate ?? todayStr());
    const [recurrence, setRecurrence] = useState<Chore["recurrence"]>(chore?.recurrence ?? "none");
    const [note, setNote] = useState(chore?.note ?? "");
    const [reminderTime, setReminderTime] = useState(chore?.reminderTime ?? "");

    const inp: React.CSSProperties = {
        width: "100%", padding: "8px 10px",
        border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
        fontSize: 14, background: "var(--color-background-primary,#fff)",
        color: "var(--color-text-primary,#111)", marginTop: 6, display: "block",
    };
    const lbl: React.CSSProperties = {
        fontSize: 13, color: "var(--color-text-secondary)", display: "block", marginTop: 14,
    };

    const handleSave = () => {
        if (!name.trim()) return;
        onSave({
            id: chore?.id ?? genId(), name: name.trim(), assigneeId,
            startDate, recurrence, note, done: chore?.done ?? {},
            reminderTime: reminderTime || undefined,
        });
    };

    return (
        <Modal title={chore ? "Edit chore" : "Add chore"} onClose={onClose}>
            <label style={lbl}>Chore name
                <input style={inp} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Clean kitchen" />
            </label>
            <label style={lbl}>Assigned to
                <select style={inp} value={assigneeId} onChange={e => setAssigneeId(e.target.value)}>
                    <option value="">— Unassigned —</option>
                    {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
            </label>
            <label style={lbl}>Start date
                <input type="date" style={inp} value={startDate} onChange={e => setStartDate(e.target.value)} />
            </label>
            <label style={lbl}>Recurrence
                <select style={inp} value={recurrence} onChange={e => setRecurrence(e.target.value as Chore["recurrence"])}>
                    <option value="none">One-time</option>
                    <option value="weekly">Weekly</option>
                </select>
            </label>
            <label style={lbl}>Note (optional)
                <textarea style={{ ...inp, resize: "vertical", minHeight: 60 }} value={note}
                    onChange={e => setNote(e.target.value)} placeholder="Any details…" />
            </label>
            <label style={lbl}>
                Reminder time (push notification)
                {notifPermission !== "granted" && (
                    <span style={{ marginLeft: 8, fontSize: 11, color: "#f59e0b" }}>
                        — enable notifications first in Settings
                    </span>
                )}
                <input type="time" style={inp} value={reminderTime}
                    onChange={e => setReminderTime(e.target.value)}
                    disabled={notifPermission !== "granted"} />
            </label>
            <div style={{ display: "flex", gap: 8, marginTop: 20, justifyContent: "flex-end" }}>
                <button onClick={onClose} style={{
                    padding: "8px 16px",
                    border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
                    background: "none", fontSize: 14, color: "var(--color-text-primary)", cursor: "pointer"
                }}>
                    Cancel
                </button>
                <button onClick={handleSave} style={{
                    padding: "8px 16px", border: "none",
                    borderRadius: 8, background: "#3b82f6", color: "#fff", fontSize: 14,
                    fontWeight: 500, cursor: "pointer"
                }}>
                    Save
                </button>
            </div>
        </Modal>
    );
};

// ─── Member modal ─────────────────────────────────────────────────────────────

interface MemberModalProps {
    member?: Member;
    onSave: (m: Member) => void;
    onClose: () => void;
}

const MemberModal: React.FC<MemberModalProps> = ({ member, onSave, onClose }) => {
    const [name, setName] = useState(member?.name ?? "");
    const [color, setColor] = useState(member?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]);

    const inp: React.CSSProperties = {
        width: "100%", padding: "8px 10px",
        border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
        fontSize: 14, background: "var(--color-background-primary,#fff)",
        color: "var(--color-text-primary,#111)", marginTop: 6, display: "block",
    };

    return (
        <Modal title={member ? "Edit member" : "Add team member"} onClose={onClose}>
            <label style={{ fontSize: 13, color: "var(--color-text-secondary)", display: "block" }}>
                Name
                <input style={inp} value={name} onChange={e => setName(e.target.value)} placeholder="Full name" />
            </label>
            <div style={{ marginTop: 14 }}>
                <span style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>Color</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    {COLORS.map(c => (
                        <div key={c} onClick={() => setColor(c)} style={{
                            width: 28, height: 28, borderRadius: "50%", background: c, cursor: "pointer",
                            border: color === c ? "3px solid var(--color-text-primary,#111)" : "3px solid transparent",
                            transition: "border 0.1s",
                        }} />
                    ))}
                </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 20, justifyContent: "flex-end" }}>
                <button onClick={onClose} style={{
                    padding: "8px 16px",
                    border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
                    background: "none", fontSize: 14, color: "var(--color-text-primary)", cursor: "pointer"
                }}>
                    Cancel
                </button>
                <button onClick={() => { if (name.trim()) onSave({ id: member?.id ?? genId(), name: name.trim(), color }); }}
                    style={{
                        padding: "8px 16px", border: "none", borderRadius: 8,
                        background: "#3b82f6", color: "#fff", fontSize: 14, fontWeight: 500, cursor: "pointer"
                    }}>
                    Save
                </button>
            </div>
        </Modal>
    );
};

// ─── Day detail modal ─────────────────────────────────────────────────────────

interface DayChoreModalProps {
    date: string;
    choresOnDay: DayEntry[];
    members: Member[];
    onClose: () => void;
    onAdd: (date: string) => void;
    onToggleDone: (choreId: string, date: string) => void;
    onEdit: (chore: Chore) => void;
    onDelete: (choreId: string) => void;
}

const DayChoreModal: React.FC<DayChoreModalProps> = ({
    date, choresOnDay, onClose, onAdd, onToggleDone, onEdit, onDelete,
}) => {
    const fmt = parseDate(date).toLocaleDateString("en-US",
        { weekday: "long", month: "long", day: "numeric" });

    return (
        <Modal title={fmt} onClose={onClose}>
            {choresOnDay.length === 0 && (
                <p style={{ fontSize: 14, color: "var(--color-text-secondary)", marginBottom: 12 }}>
                    No chores scheduled.
                </p>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {choresOnDay.map(({ chore, member }) => {
                    const isDone = !!chore.done?.[date];
                    return (
                        <div key={chore.id} style={{
                            display: "flex", alignItems: "center", gap: 10,
                            padding: "10px 12px",
                            border: "0.5px solid var(--color-border-tertiary,#e5e7eb)", borderRadius: 8,
                            background: isDone ? "var(--color-background-secondary,#f9fafb)"
                                : "var(--color-background-primary,#fff)",
                        }}>
                            <input type="checkbox" checked={isDone}
                                onChange={() => onToggleDone(chore.id, date)}
                                style={{ width: 16, height: 16, cursor: "pointer", accentColor: "#3b82f6" }} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{
                                    fontSize: 14, fontWeight: 500,
                                    textDecoration: isDone ? "line-through" : "none",
                                    color: isDone ? "var(--color-text-secondary)" : "var(--color-text-primary)",
                                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"
                                }}>
                                    {chore.name}
                                </div>
                                <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginTop: 2 }}>
                                    {chore.recurrence === "weekly" ? "Weekly" : "One-time"}
                                    {chore.reminderTime && ` · reminder ${chore.reminderTime}`}
                                    {chore.note && ` · ${chore.note}`}
                                </div>
                            </div>
                            {member && <Avatar member={member} size={24} />}
                            <button onClick={() => onEdit(chore)} style={{
                                background: "none",
                                border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 6,
                                padding: "4px 10px", fontSize: 12, color: "var(--color-text-primary)", cursor: "pointer"
                            }}>
                                Edit
                            </button>
                            <button onClick={() => { if (window.confirm("Delete this chore?")) onDelete(chore.id); }}
                                style={{
                                    background: "none", border: "0.5px solid #fca5a5", borderRadius: 6,
                                    padding: "4px 10px", fontSize: 12, color: "#ef4444", cursor: "pointer"
                                }}>
                                Del
                            </button>
                        </div>
                    );
                })}
            </div>
            <div style={{
                marginTop: 16, paddingTop: 12,
                borderTop: "0.5px solid var(--color-border-tertiary,#e5e7eb)"
            }}>
                <button onClick={() => onAdd(date)} style={{
                    width: "100%", padding: "9px",
                    border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
                    background: "none", fontSize: 14, color: "var(--color-text-primary)", cursor: "pointer"
                }}>
                    + Add chore on this day
                </button>
            </div>
        </Modal>
    );
};

// ─── History view ─────────────────────────────────────────────────────────────

interface HistoryViewProps {
    chores: Chore[];
    members: Member[];
}

const HistoryView: React.FC<HistoryViewProps> = ({ chores, members }) => {
    const memberMap = Object.fromEntries(members.map(m => [m.id, m]));
    const today = new Date();
    // Build last 8 weeks of history
    const weeks: { label: string; dates: string[] }[] = [];
    for (let w = 7; w >= 0; w--) {
        const dates: string[] = [];
        for (let d = 0; d < 7; d++) {
            const dt = new Date(today);
            dt.setDate(today.getDate() - w * 7 - (6 - d));
            dates.push(dt.toISOString().slice(0, 10));
        }
        const start = parseDate(dates[0]).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const end = parseDate(dates[6]).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        weeks.push({ label: `${start}–${end}`, dates });
    }

    // Aggregate per chore
    const rows = chores.map(chore => {
        const fired = new Set(allFiredDates(chore));
        const weekStats = weeks.map(({ dates }) => {
            const relevant = dates.filter(d => fired.has(d));
            const done = relevant.filter(d => chore.done?.[d]).length;
            const missed = relevant.filter(d => !chore.done?.[d] && d < todayStr()).length;
            return { total: relevant.length, done, missed };
        });
        const totalFired = [...fired].filter(d => d <= todayStr()).length;
        const totalDone = [...fired].filter(d => chore.done?.[d]).length;
        const rate = totalFired > 0 ? Math.round((totalDone / totalFired) * 100) : null;
        return { chore, weekStats, rate, member: memberMap[chore.assigneeId] ?? null };
    });

    const cellW = 58;

    return (
        <div>
            <div style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: 16 }}>
                Completion history — last 8 weeks. Green = done, red = missed, gray = not scheduled.
            </div>
            {rows.length === 0 && (
                <div style={{
                    padding: "2rem", textAlign: "center",
                    color: "var(--color-text-secondary)", fontSize: 14,
                    border: "0.5px solid var(--color-border-tertiary,#e5e7eb)", borderRadius: 10
                }}>
                    No chores yet.
                </div>
            )}
            {rows.length > 0 && (
                <div style={{ overflowX: "auto" }}>
                    <table style={{ borderCollapse: "collapse", fontSize: 13, width: "100%", minWidth: 640 }}>
                        <thead>
                            <tr>
                                <th style={{
                                    textAlign: "left", padding: "6px 10px 6px 0",
                                    fontWeight: 500, color: "var(--color-text-secondary)",
                                    borderBottom: "0.5px solid var(--color-border-tertiary,#e5e7eb)",
                                    minWidth: 160
                                }}>Chore</th>
                                {weeks.map((w, i) => (
                                    <th key={i} style={{
                                        padding: "6px 4px", fontWeight: 400,
                                        color: "var(--color-text-secondary)", textAlign: "center",
                                        borderBottom: "0.5px solid var(--color-border-tertiary,#e5e7eb)",
                                        fontSize: 11, width: cellW
                                    }}>
                                        {w.label}
                                    </th>
                                ))}
                                <th style={{
                                    padding: "6px 8px", fontWeight: 500,
                                    color: "var(--color-text-secondary)", textAlign: "center",
                                    borderBottom: "0.5px solid var(--color-border-tertiary,#e5e7eb)",
                                    width: 56
                                }}>Rate</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ chore, weekStats, rate, member }) => (
                                <tr key={chore.id} style={{ borderBottom: "0.5px solid var(--color-border-tertiary,#e5e7eb)" }}>
                                    <td style={{ padding: "8px 10px 8px 0" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                            {member && <Avatar member={member} size={20} />}
                                            <div>
                                                <div style={{ fontWeight: 500, fontSize: 13 }}>{chore.name}</div>
                                                {member && <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{member.name}</div>}
                                            </div>
                                        </div>
                                    </td>
                                    {weekStats.map((s, i) => {
                                        const bg = s.total === 0 ? "transparent"
                                            : s.done > 0 && s.missed === 0 ? "#d1fae5"
                                                : s.done > 0 ? "#fef3c7"
                                                    : s.missed > 0 ? "#fee2e2"
                                                        : "transparent";
                                        const txt = s.total === 0 ? ""
                                            : s.done > 0 && s.missed === 0 ? "✓"
                                                : s.done > 0 ? `${s.done}/${s.total}`
                                                    : s.missed > 0 ? "✗"
                                                        : "—";
                                        const color = s.total === 0 ? "var(--color-text-secondary)"
                                            : s.done > 0 && s.missed === 0 ? "#065f46"
                                                : s.done > 0 ? "#92400e"
                                                    : "#991b1b";
                                        return (
                                            <td key={i} style={{ padding: "8px 4px", textAlign: "center" }}>
                                                <div style={{
                                                    display: "inline-flex", alignItems: "center",
                                                    justifyContent: "center", width: 44, height: 28,
                                                    borderRadius: 6, background: bg, fontSize: 12,
                                                    fontWeight: 500, color
                                                }}>
                                                    {txt}
                                                </div>
                                            </td>
                                        );
                                    })}
                                    <td style={{ padding: "8px", textAlign: "center" }}>
                                        {rate !== null ? (
                                            <span style={{
                                                fontSize: 13, fontWeight: 500,
                                                color: rate >= 80 ? "#065f46" : rate >= 50 ? "#92400e" : "#991b1b"
                                            }}>
                                                {rate}%
                                            </span>
                                        ) : (
                                            <span style={{ color: "var(--color-text-secondary)", fontSize: 12 }}>—</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};

// ─── Settings view ────────────────────────────────────────────────────────────

interface SettingsViewProps {
    notifPermission: NotificationPermission;
    onRequestPermission: () => void;
}

const SettingsView: React.FC<SettingsViewProps> = ({ notifPermission, onRequestPermission }) => {
    const statusColor = notifPermission === "granted" ? "#065f46"
        : notifPermission === "denied" ? "#991b1b"
            : "#92400e";
    const statusBg = notifPermission === "granted" ? "#d1fae5"
        : notifPermission === "denied" ? "#fee2e2"
            : "#fef3c7";

    return (
        <div style={{ maxWidth: 480 }}>
            <h3 style={{ fontSize: 15, fontWeight: 500, marginBottom: 16 }}>Notifications</h3>
            <div style={{
                padding: "1rem 1.25rem",
                border: "0.5px solid var(--color-border-tertiary,#e5e7eb)",
                borderRadius: 10, background: "var(--color-background-primary,#fff)"
            }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div>
                        <div style={{ fontSize: 14, fontWeight: 500 }}>Browser push notifications</div>
                        <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginTop: 4 }}>
                            Allow chore reminders to appear as notifications, even when the tab is not in focus.
                        </div>
                        <div style={{ marginTop: 8 }}>
                            <span style={{
                                fontSize: 12, fontWeight: 500, padding: "3px 10px",
                                borderRadius: 6, background: statusBg, color: statusColor
                            }}>
                                {notifPermission === "granted" ? "Enabled"
                                    : notifPermission === "denied" ? "Blocked — change in browser settings"
                                        : "Not yet enabled"}
                            </span>
                        </div>
                    </div>
                    {notifPermission !== "granted" && notifPermission !== "denied" && (
                        <button onClick={onRequestPermission} style={{
                            padding: "9px 16px", border: "none", borderRadius: 8,
                            background: "#3b82f6", color: "#fff", fontSize: 14,
                            fontWeight: 500, cursor: "pointer", flexShrink: 0
                        }}>
                            Enable
                        </button>
                    )}
                </div>
                {notifPermission === "granted" && (
                    <div style={{
                        marginTop: 14, paddingTop: 12,
                        borderTop: "0.5px solid var(--color-border-tertiary,#e5e7eb)",
                        fontSize: 13, color: "var(--color-text-secondary)"
                    }}>
                        Set a reminder time per chore when adding or editing a chore.
                        Reminders fire once daily when the page is open.
                    </div>
                )}
            </div>
        </div>
    );
};

// ─── App ──────────────────────────────────────────────────────────────────────

type View = "calendar" | "chores" | "history" | "team" | "settings";

const App: React.FC = () => {
    const [chores, setChores] = useState<Chore[]>(() => load<Chore[]>("oc_chores", []));
    const [members, setMembers] = useState<Member[]>(() => load<Member[]>("oc_members", DEFAULT_MEMBERS));
    const [view, setView] = useState<View>("calendar");

    const today = new Date();
    const [year, setYear] = useState(today.getFullYear());
    const [month, setMonth] = useState(today.getMonth());

    const [choreModal, setChoreModal] = useState<false | "add" | "edit">(false);
    const [editChoreInit, setEditChoreInit] = useState<Partial<Chore> | undefined>();
    const [memberModal, setMemberModal] = useState<false | "add" | { type: "edit"; member: Member }>(false);
    const [dayModal, setDayModal] = useState<string | null>(null);

    const [notifPermission, setNotifPermission] =
        useState<NotificationPermission>(() =>
            "Notification" in window ? Notification.permission : "denied");

    const memberMap = Object.fromEntries(members.map(m => [m.id, m]));

    useEffect(() => save("oc_chores", chores), [chores]);
    useEffect(() => save("oc_members", members), [members]);

    useEffect(() => {
        scheduleReminders(chores, memberMap);
    }, [chores, members, notifPermission]);

    // ── chore CRUD ──

    const saveChore = (c: Chore) => {
        setChores(prev => {
            const idx = prev.findIndex(x => x.id === c.id);
            if (idx >= 0) { const n = [...prev]; n[idx] = c; return n; }
            return [...prev, c];
        });
        setChoreModal(false);
        setEditChoreInit(undefined);
    };

    const deleteChore = (id: string) => {
        setChores(prev => prev.filter(c => c.id !== id));
        setDayModal(null);
    };

    const toggleDone = (id: string, date: string) => {
        setChores(prev => prev.map(c => {
            if (c.id !== id) return c;
            return { ...c, done: { ...c.done, [date]: !c.done?.[date] } };
        }));
    };

    // ── member CRUD ──

    const saveMember = (m: Member) => {
        setMembers(prev => {
            const idx = prev.findIndex(x => x.id === m.id);
            if (idx >= 0) { const n = [...prev]; n[idx] = m; return n; }
            return [...prev, m];
        });
        setMemberModal(false);
    };

    const deleteMember = (id: string) => {
        if (!window.confirm("Remove this team member?")) return;
        setMembers(prev => prev.filter(m => m.id !== id));
    };

    // ── calendar helpers ──

    const getChoresForDate = useCallback((ds: string): DayEntry[] =>
        chores.flatMap(chore => {
            const dates = expandChore(chore, year, month);
            return dates.includes(ds) ? [{ chore, member: memberMap[chore.assigneeId] ?? null }] : [];
        }), [chores, members, year, month]);

    const todayS = todayStr();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);

    const prevMonth = () => { if (month === 0) { setYear(y => y - 1); setMonth(11); } else setMonth(m => m - 1); };
    const nextMonth = () => { if (month === 11) { setYear(y => y + 1); setMonth(0); } else setMonth(m => m + 1); };

    const requestPermission = async () => {
        const p = await requestNotificationPermission();
        setNotifPermission(p);
    };

    // ── UI helpers ──

    const tabBtn = (label: string, key: View) => (
        <button onClick={() => setView(key)} style={{
            padding: "7px 14px",
            border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
            background: view === key ? "#3b82f6" : "none",
            color: view === key ? "#fff" : "var(--color-text-primary)",
            fontSize: 13, fontWeight: view === key ? 500 : 400, cursor: "pointer",
        }}>
            {label}
        </button>
    );

    return (
        <div style={{ padding: "1rem", maxWidth: 920, margin: "0 auto", minHeight: 400 }}>

            {/* Top bar */}
            <div style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                flexWrap: "wrap", gap: 10, marginBottom: 16
            }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {tabBtn("Calendar", "calendar")}
                    {tabBtn("Chores", "chores")}
                    {tabBtn("History", "history")}
                    {tabBtn("Team", "team")}
                    {tabBtn("Settings", "settings")}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => { setEditChoreInit(undefined); setChoreModal("add"); }}
                        style={{
                            padding: "7px 14px", border: "none", borderRadius: 8,
                            background: "#3b82f6", color: "#fff", fontSize: 13, fontWeight: 500, cursor: "pointer"
                        }}>
                        + Chore
                    </button>
                    <button onClick={() => setMemberModal("add")}
                        style={{
                            padding: "7px 14px",
                            border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 8,
                            background: "none", color: "var(--color-text-primary)", fontSize: 13, cursor: "pointer"
                        }}>
                        + Member
                    </button>
                </div>
            </div>

            {/* ── Calendar ── */}
            {view === "calendar" && (
                <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                        <button onClick={prevMonth} style={{
                            background: "none",
                            border: "0.5px solid var(--color-border-secondary,#d1d5db)",
                            borderRadius: 6, padding: "4px 10px", fontSize: 14, cursor: "pointer",
                            color: "var(--color-text-primary)"
                        }}>‹</button>
                        <span style={{ fontWeight: 500, fontSize: 16, minWidth: 160, textAlign: "center" }}>
                            {MONTHS[month]} {year}
                        </span>
                        <button onClick={nextMonth} style={{
                            background: "none",
                            border: "0.5px solid var(--color-border-secondary,#d1d5db)",
                            borderRadius: 6, padding: "4px 10px", fontSize: 14, cursor: "pointer",
                            color: "var(--color-text-primary)"
                        }}>›</button>
                        <button onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()); }}
                            style={{
                                marginLeft: "auto", background: "none",
                                border: "0.5px solid var(--color-border-secondary,#d1d5db)",
                                borderRadius: 6, padding: "4px 10px", fontSize: 12, cursor: "pointer",
                                color: "var(--color-text-secondary)"
                            }}>Today</button>
                    </div>
                    <div style={{
                        display: "grid", gridTemplateColumns: "repeat(7,1fr)",
                        border: "0.5px solid var(--color-border-tertiary,#e5e7eb)", borderRadius: 10, overflow: "hidden"
                    }}>
                        {DAYS.map(d => (
                            <div key={d} style={{
                                padding: "6px", textAlign: "center", fontSize: 12,
                                fontWeight: 500, color: "var(--color-text-secondary)",
                                background: "var(--color-background-secondary,#f9fafb)",
                                borderBottom: "0.5px solid var(--color-border-tertiary,#e5e7eb)"
                            }}>{d}</div>
                        ))}
                        {cells.map((day, i) => {
                            if (!day) return (
                                <div key={"e" + i} style={{
                                    minHeight: 80,
                                    background: "var(--color-background-secondary,#f9fafb)",
                                    borderRight: i % 7 !== 6 ? "0.5px solid var(--color-border-tertiary,#e5e7eb)" : "none",
                                    borderBottom: i < cells.length - 7 ? "0.5px solid var(--color-border-tertiary,#e5e7eb)" : "none"
                                }} />
                            );
                            const ds = dateStr(year, month, day);
                            const dayChores = getChoresForDate(ds);
                            const isToday = ds === todayS;
                            return (
                                <div key={ds} onClick={() => setDayModal(ds)} style={{
                                    minHeight: 80, padding: "4px", cursor: "pointer",
                                    borderRight: i % 7 !== 6 ? "0.5px solid var(--color-border-tertiary,#e5e7eb)" : "none",
                                    borderBottom: i < cells.length - 7 ? "0.5px solid var(--color-border-tertiary,#e5e7eb)" : "none",
                                    background: "var(--color-background-primary,#fff)", transition: "background 0.1s",
                                }}
                                    onMouseEnter={e => (e.currentTarget.style.background = "var(--color-background-secondary,#f9fafb)")}
                                    onMouseLeave={e => (e.currentTarget.style.background = "var(--color-background-primary,#fff)")}
                                >
                                    <div style={{
                                        fontSize: 12, fontWeight: isToday ? 700 : 400,
                                        color: isToday ? "#fff" : "var(--color-text-primary)",
                                        background: isToday ? "#3b82f6" : "none", borderRadius: "50%",
                                        width: 22, height: 22, display: "flex", alignItems: "center",
                                        justifyContent: "center", marginBottom: 2
                                    }}>{day}</div>
                                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                        {dayChores.slice(0, 3).map(({ chore, member }) => {
                                            const isDone = !!chore.done?.[ds];
                                            return (
                                                <div key={chore.id} style={{
                                                    fontSize: 11, padding: "2px 5px", borderRadius: 4,
                                                    background: member ? member.color + "22" : "#f3f4f6",
                                                    color: member ? member.color : "var(--color-text-secondary)",
                                                    borderLeft: `3px solid ${member ? member.color : "#d1d5db"}`,
                                                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                                                    textDecoration: isDone ? "line-through" : "none"
                                                }}>
                                                    {chore.name}
                                                </div>
                                            );
                                        })}
                                        {dayChores.length > 3 && (
                                            <div style={{ fontSize: 10, color: "var(--color-text-secondary)", paddingLeft: 4 }}>
                                                +{dayChores.length - 3} more
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ── Chores list ── */}
            {view === "chores" && (
                <div>
                    <div style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: 12 }}>
                        All chores — click edit or delete to manage
                    </div>
                    {chores.length === 0 && (
                        <div style={{
                            padding: "2rem", textAlign: "center",
                            color: "var(--color-text-secondary)", fontSize: 14,
                            border: "0.5px solid var(--color-border-tertiary,#e5e7eb)", borderRadius: 10
                        }}>
                            No chores yet. Click "+ Chore" to add one.
                        </div>
                    )}
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {chores.map(chore => {
                            const member = memberMap[chore.assigneeId] ?? null;
                            return (
                                <div key={chore.id} style={{
                                    display: "flex", alignItems: "center", gap: 12,
                                    padding: "10px 14px",
                                    border: "0.5px solid var(--color-border-tertiary,#e5e7eb)", borderRadius: 8,
                                    background: "var(--color-background-primary,#fff)"
                                }}>
                                    <div style={{
                                        width: 4, height: 36, borderRadius: 2,
                                        background: member ? member.color : "#d1d5db", flexShrink: 0
                                    }} />
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{
                                            fontSize: 14, fontWeight: 500,
                                            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"
                                        }}>
                                            {chore.name}
                                        </div>
                                        <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginTop: 2 }}>
                                            {chore.recurrence === "weekly"
                                                ? `Weekly from ${chore.startDate}`
                                                : `One-time on ${chore.startDate}`}
                                            {chore.reminderTime && ` · reminder at ${chore.reminderTime}`}
                                            {chore.note && ` · ${chore.note}`}
                                        </div>
                                    </div>
                                    {member && (
                                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                            <Avatar member={member} size={24} />
                                            <span style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>{member.name}</span>
                                        </div>
                                    )}
                                    <button onClick={() => { setEditChoreInit(chore); setChoreModal("edit"); }}
                                        style={{
                                            background: "none",
                                            border: "0.5px solid var(--color-border-secondary,#d1d5db)", borderRadius: 6,
                                            padding: "4px 10px", fontSize: 12, color: "var(--color-text-primary)", cursor: "pointer"
                                        }}>
                                        Edit
                                    </button>
                                    <button onClick={() => deleteChore(chore.id)}
                                        style={{
                                            background: "none", border: "0.5px solid #fca5a5",
                                            borderRadius: 6, padding: "4px 10px", fontSize: 12,
                                            color: "#ef4444", cursor: "pointer"
                                        }}>
                                        Delete
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ── History ── */}
            {view === "history" && <HistoryView chores={chores} members={members} />}

            {/* ── Team ── */}
            {view === "team" && (
                <div>
                    <div style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: 12 }}>
                        Team members ({members.length})
                    </div>
                    {members.length === 0 && (
                        <div style={{
                            padding: "2rem", textAlign: "center",
                            color: "var(--color-text-secondary)", fontSize: 14,
                            border: "0.5px solid var(--color-border-tertiary,#e5e7eb)", borderRadius: 10
                        }}>
                            No members yet.
                        </div>
                    )}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 10 }}>
                        {members.map(m => {
                            const assigned = chores.filter(c => c.assigneeId === m.id).length;
                            return (
                                <div key={m.id} style={{
                                    padding: "14px 16px",
                                    border: "0.5px solid var(--color-border-tertiary,#e5e7eb)",
                                    borderRadius: 10, background: "var(--color-background-primary,#fff)",
                                    display: "flex", flexDirection: "column", gap: 10
                                }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                        <Avatar member={m} size={38} />
                                        <div>
                                            <div style={{ fontSize: 14, fontWeight: 500 }}>{m.name}</div>
                                            <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                                                {assigned} chore{assigned !== 1 ? "s" : ""}
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ display: "flex", gap: 6 }}>
                                        <button onClick={() => setMemberModal({ type: "edit", member: m })}
                                            style={{
                                                flex: 1, background: "none",
                                                border: "0.5px solid var(--color-border-secondary,#d1d5db)",
                                                borderRadius: 6, padding: "5px", fontSize: 12,
                                                cursor: "pointer", color: "var(--color-text-primary)"
                                            }}>Edit</button>
                                        <button onClick={() => deleteMember(m.id)}
                                            style={{
                                                flex: 1, background: "none", border: "0.5px solid #fca5a5",
                                                borderRadius: 6, padding: "5px", fontSize: 12,
                                                cursor: "pointer", color: "#ef4444"
                                            }}>Remove</button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ── Settings ── */}
            {view === "settings" && (
                <SettingsView notifPermission={notifPermission} onRequestPermission={requestPermission} />
            )}

            {/* ── Modals ── */}
            {choreModal && (
                <ChoreModal
                    chore={editChoreInit as Chore | undefined}
                    members={members}
                    notifPermission={notifPermission}
                    onSave={saveChore}
                    onClose={() => { setChoreModal(false); setEditChoreInit(undefined); }}
                />
            )}

            {memberModal === "add" && (
                <MemberModal onSave={saveMember} onClose={() => setMemberModal(false)} />
            )}
            {memberModal && typeof memberModal === "object" && (
                <MemberModal member={memberModal.member} onSave={saveMember} onClose={() => setMemberModal(false)} />
            )}

            {dayModal && (
                <DayChoreModal
                    date={dayModal}
                    choresOnDay={getChoresForDate(dayModal)}
                    members={members}
                    onClose={() => setDayModal(null)}
                    onAdd={date => { setDayModal(null); setEditChoreInit({ startDate: date }); setChoreModal("add"); }}
                    onToggleDone={toggleDone}
                    onEdit={chore => { setDayModal(null); setEditChoreInit(chore); setChoreModal("edit"); }}
                    onDelete={deleteChore}
                />
            )}
        </div>
    );
};

export default App;
