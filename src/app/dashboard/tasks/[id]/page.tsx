"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Shield } from "lucide-react";

type Task = { id: string; due_date: string | null };
type Column = { id: string; name: string; tasks: Task[] };
type Board = { id: string; columns: Column[] };

export default function KanbanBoardPage(props: { params: Promise<{ id: string }> }) {
  const { id } = use(props.params);
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/tasks/boards/${encodeURIComponent(id)}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(response.status === 404 ? "Board not found." : "Could not load this board.");
        return data.board as Board;
      })
      .then((loadedBoard) => { if (!cancelled) setBoard(loadedBoard); })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Could not load this board.");
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-main)" }}>
      <header style={{ padding: "1rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--glass-border)", background: "var(--glass-bg)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <Link href="/dashboard/tasks" style={{ color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: "0.5rem", textDecoration: "none" }}><ArrowLeft size={18} /> Boards</Link>
          <h1 style={{ fontSize: "1.2rem", margin: 0 }}>Encrypted board</h1>
          <span style={{ color: "#e74c3c", display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem" }}><Shield size={15} /> Title encrypted</span>
        </div>
      </header>
      <section style={{ padding: "1.5rem 2rem" }}>
        {loading ? <p style={{ color: "var(--text-secondary)" }}>Loading board…</p> : null}
        {error ? <p role="alert" style={{ color: "#e74c3c" }}>{error}</p> : null}
        {board ? (
          <>
            {board.columns.length === 0 ? <p style={{ color: "var(--text-secondary)" }}>This board has no columns.</p> : (
              <div style={{ display: "flex", alignItems: "flex-start", gap: "1rem", overflowX: "auto" }}>
                {board.columns.map((column) => (
                  <section key={column.id} style={{ minWidth: "280px", maxWidth: "280px", background: "rgba(0,0,0,0.16)", borderRadius: "var(--radius-md)", padding: "1rem" }}>
                    <h2 style={{ fontSize: "1rem", margin: "0 0 1rem" }}>{column.name}</h2>
                    <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", margin: "0 0 0.75rem" }}>{column.tasks.length} encrypted tasks</p>
                    {column.tasks.map((task) => (
                      <article key={task.id} style={{ background: "var(--glass-bg)", border: "1px solid var(--glass-border)", padding: "0.8rem", borderRadius: "var(--radius-sm)", marginBottom: "0.6rem" }}>
                        <p style={{ margin: 0 }}>Encrypted task</p>
                        {task.due_date ? <time style={{ display: "block", marginTop: "0.5rem", fontSize: "0.75rem", color: "var(--text-secondary)" }}>{new Date(task.due_date).toLocaleDateString()}</time> : null}
                      </article>
                    ))}
                  </section>
                ))}
              </div>
            )}
            <p style={{ color: "var(--text-secondary)", lineHeight: 1.6, marginTop: "1.5rem" }}>
              Titles and descriptions remain encrypted because this device has no task key recovery. Creating, editing, and sharing tasks are not available here.
            </p>
          </>
        ) : null}
      </section>
    </main>
  );
}
