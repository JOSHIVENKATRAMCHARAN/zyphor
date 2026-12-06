"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2 } from "lucide-react";
import { generateAESKey, encryptTextWithAES } from "@/lib/crypto";
import { storeNoteKey } from "@/lib/note-key-store";

export function NewNoteButton() {
  const router = useRouter();
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreateNote = async () => {
    setIsCreating(true);
    setError(null);
    let createdNoteId: string | null = null;
    try {
      const aesKey = await generateAESKey();
      const encryptedTitle = await encryptTextWithAES(aesKey, "Untitled Note");
      const encryptedContent = await encryptTextWithAES(aesKey, "");

      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          encrypted_title: encryptedTitle.ciphertext,
          title_iv: encryptedTitle.iv,
          encrypted_content: encryptedContent.ciphertext,
          content_iv: encryptedContent.iv,
        })
      });

      if (!res.ok) throw new Error("Failed to create note");
      const data = await res.json();
      createdNoteId = data.note.id;
      await storeNoteKey(data.note.id, aesKey);

      router.push(`/dashboard/notes/${data.note.id}`);
    } catch (err) {
      console.error(err);
      if (createdNoteId) {
        await fetch(`/api/notes/${encodeURIComponent(createdNoteId)}`, { method: "DELETE" }).catch(() => undefined);
      }
      setError(err instanceof Error ? err.message : "Could not create the note on this device.");
      setIsCreating(false);
    }
  };

  return (
    <div>
      <button
        className="btn btn-primary"
        onClick={handleCreateNote}
        disabled={isCreating}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", marginBottom: "1rem", background: "#e67e22", width: "100%" }}
      >
        {isCreating ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
        {isCreating ? "Creating..." : "New Note"}
      </button>
      {error ? <p role="alert" style={{ color: "#e74c3c", fontSize: "0.85rem" }}>{error}</p> : null}
    </div>
  );
}
