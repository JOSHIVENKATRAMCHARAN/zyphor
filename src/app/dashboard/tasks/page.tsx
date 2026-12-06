import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Kanban } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const sessionUser = await getUser();
  if (!sessionUser) redirect("/login");

  const boards = await prisma.taskBoard.findMany({
    where: { user_id: sessionUser.id },
    orderBy: { created_at: "desc" },
    include: { columns: { include: { _count: { select: { tasks: true } } } } },
  });

  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-main)" }}>
      <header style={{ padding: "1rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--glass-border)", background: "var(--glass-bg)" }}>
        <h1 style={{ fontSize: "1.25rem", fontWeight: "700" }}>Zyphor Tasks</h1>
        <Link href="/dashboard" className="btn btn-secondary" style={{ padding: "0.5rem 1rem", border: "none", background: "transparent" }}>
          <ArrowLeft size={16} /> Dashboard
        </Link>
      </header>
      <section style={{ padding: "2rem", maxWidth: "1100px", margin: "0 auto" }}>
        <h2 style={{ fontSize: "1.5rem", fontWeight: "600", marginBottom: "1.5rem" }}>Your boards</h2>
        {boards.length === 0 ? (
          <p style={{ color: "var(--text-secondary)" }}>No task boards are stored for this account.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "1rem" }}>
            {boards.map((board) => {
              const taskCount = board.columns.reduce((total, column) => total + column._count.tasks, 0);
              return (
                <Link key={board.id} href={`/dashboard/tasks/${board.id}`} style={{ color: "inherit", textDecoration: "none" }}>
                  <article style={{ background: "var(--glass-bg)", border: "1px solid var(--glass-border)", borderRadius: "var(--radius-md)", padding: "1.25rem", minHeight: "130px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1rem" }}>
                      <Kanban size={22} color="#e74c3c" />
                      <h3 style={{ margin: 0, fontWeight: 600 }}>Encrypted board</h3>
                    </div>
                    <p style={{ color: "var(--text-secondary)", margin: 0 }}>
                      {board.columns.length} columns · {taskCount} encrypted tasks
                    </p>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.75rem" }}>
                      Board title requires a device key to read.
                    </span>
                  </article>
                </Link>
              );
            })}
          </div>
        )}
        <p style={{ color: "var(--text-secondary)", marginTop: "2rem", lineHeight: 1.6 }}>
          Board and task titles are encrypted. Device key recovery and create/edit controls are not connected in this interface.
        </p>
      </section>
    </main>
  );
}
