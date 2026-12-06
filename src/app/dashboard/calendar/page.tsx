"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(new Date());

  // Helper to get days in month
  const getDaysInMonth = (year: number, month: number) => {
    return new Date(year, month + 1, 0).getDate();
  };

  const daysInMonth = getDaysInMonth(currentDate.getFullYear(), currentDate.getMonth());
  const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();

  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const paddingDays = Array.from({ length: firstDayOfMonth }, (_, i) => i);

  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  const handlePrevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  return (
    <main style={{ height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden", background: "var(--bg-main)" }}>
      {/* Header */}
      <header style={{ padding: "1rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--glass-border)", background: "var(--glass-bg)", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <Link href="/dashboard" style={{ textDecoration: "none", color: "inherit", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <h1 style={{ fontSize: "1.25rem", fontWeight: "700", margin: 0 }}>Zyphor Calendar</h1>
          </Link>
          <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Calendar preview</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <button className="btn btn-secondary" style={{ padding: "0.5rem", border: "1px solid var(--glass-border)", background: "transparent", cursor: "pointer" }} onClick={handlePrevMonth}>
            <ChevronLeft size={20} />
          </button>
          <h2 style={{ fontSize: "1.1rem", fontWeight: "600", width: "150px", textAlign: "center", margin: 0 }}>
            {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
          </h2>
          <button className="btn btn-secondary" style={{ padding: "0.5rem", border: "1px solid var(--glass-border)", background: "transparent", cursor: "pointer" }} onClick={handleNextMonth}>
            <ChevronRight size={20} />
          </button>
        </div>

        <Link href="/dashboard" className="btn btn-secondary" style={{ padding: "0.5rem 1rem", border: "none", background: "transparent" }}>
          <ArrowLeft size={16} /> Dashboard
        </Link>
      </header>

      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "1.5rem", overflow: "auto" }}>
          <p style={{ maxWidth: "900px", color: "var(--text-secondary)", lineHeight: 1.6, margin: "0 auto 1rem", width: "100%" }}>
            Calendar records can be stored by the API, but this screen does not load events or decrypt their titles. Event creation and calendar management are not connected.
          </p>
          {/* Days of Week Header */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "1rem", marginBottom: "1rem" }}>
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => (
              <div key={day} style={{ textAlign: "center", fontWeight: "600", color: "var(--text-secondary)", fontSize: "0.9rem" }}>
                {day}
              </div>
            ))}
          </div>

          {/* Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gridAutoRows: "1fr", gap: "0.5rem", flex: 1 }}>
            {paddingDays.map(i => (
              <div key={`padding-${i}`} style={{ background: "rgba(255,255,255,0.02)", borderRadius: "var(--radius-sm)", border: "1px solid transparent" }} />
            ))}
            
            {days.map(day => {
              const isToday = day === new Date().getDate() && currentDate.getMonth() === new Date().getMonth() && currentDate.getFullYear() === new Date().getFullYear();
              
              return (
                <div key={day} style={{ background: "var(--glass-bg)", borderRadius: "var(--radius-sm)", border: isToday ? "1px solid #e74c3c" : "1px solid var(--glass-border)", padding: "0.5rem", display: "flex", flexDirection: "column", cursor: "pointer", transition: "background 0.2s" }} className="hover:bg-[rgba(255,255,255,0.05)]">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                    <span style={{ fontWeight: isToday ? "700" : "500", color: isToday ? "#e74c3c" : "inherit" }}>
                      {day}
                    </span>
                  </div>
                  
                </div>
              );
            })}
          </div>
      </div>
    </main>
  );
}
