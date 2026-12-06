"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageSquare, Lock, Send } from "lucide-react";
import { decryptMessage, encryptMessage } from "@/lib/key-exchange";
import { loadIdentityPrivateKey } from "@/lib/note-key-store";

type ChatUser = { id: string; name: string | null; username: string | null; avatar: string | null };
type Conversation = { id: string; user1_id: string; user2_id: string; user1: ChatUser; user2: ChatUser };
type Message = {
  id: string;
  sender_id: string;
  encrypted_content: string;
  created_at: string;
  decrypted_content?: string;
};

export default function ChatClient({ sessionUser, initialConversations }: { sessionUser: { id: string }; initialConversations: Conversation[] }) {
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [recipientPublicKey, setRecipientPublicKey] = useState<string | null>(null);
  const [ownPublicKey, setOwnPublicKey] = useState<string | null>(null);
  const [privateKey, setPrivateKey] = useState<CryptoKey | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeConvId) return;
    const conversationId = activeConvId;
    let cancelled = false;
    const conversation = initialConversations.find((item) => item.id === activeConvId);
    if (!conversation) return;
    const otherUserId = conversation.user1_id === sessionUser.id ? conversation.user2_id : conversation.user1_id;

    async function loadConversation() {
      setLoading(true);
      setLoadError(null);
      setMessages([]);
      setRecipientPublicKey(null);
      setOwnPublicKey(null);
      try {
        const [messagesResponse, recipientKeyResponse, ownKeyResponse, localPrivateKey] = await Promise.all([
          fetch(`/api/chat/messages?conversationId=${encodeURIComponent(conversationId)}`),
          fetch(`/api/keys?userId=${encodeURIComponent(otherUserId)}`),
          fetch(`/api/keys?userId=${encodeURIComponent(sessionUser.id)}`),
          loadIdentityPrivateKey(sessionUser.id),
        ]);
        const [messageData, recipientKeyData, ownKeyData] = await Promise.all([
          messagesResponse.json(), recipientKeyResponse.json(), ownKeyResponse.json(),
        ]);
        if (!messagesResponse.ok || !messageData.success) throw new Error("Could not load conversation messages.");
        if (cancelled) return;

        const decryptedMessages = await Promise.all((messageData.messages as Message[]).map(async (message) => {
          try {
            if (!localPrivateKey) throw new Error("No private key is stored on this device.");
            const decrypted_content = await decryptMessage(message.encrypted_content, localPrivateKey, sessionUser.id);
            return { ...message, decrypted_content };
          } catch {
            return { ...message, decrypted_content: undefined };
          }
        }));
        if (cancelled) return;
        setMessages(decryptedMessages);
        setPrivateKey(localPrivateKey);
        setRecipientPublicKey(recipientKeyResponse.ok && recipientKeyData.success ? recipientKeyData.public_key : null);
        setOwnPublicKey(ownKeyResponse.ok && ownKeyData.success ? ownKeyData.public_key : null);
        if (!localPrivateKey) setLoadError("This device has no private key. Set up a key on this device to read messages addressed to you.");
        else if (!recipientKeyData.success || !ownKeyData.success) setLoadError("A conversation participant has not registered a public key on this device.");
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Could not load this conversation.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadConversation();
    return () => { cancelled = true; };
  }, [activeConvId, initialConversations, sessionUser.id]);

  const activeConv = initialConversations.find((conversation) => conversation.id === activeConvId);
  const activeUser = activeConv ? (activeConv.user1_id === sessionUser.id ? activeConv.user2 : activeConv.user1) : null;

  const handleSendMessage = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!inputText.trim() || !activeConvId || !activeConv || !recipientPublicKey || !ownPublicKey || !privateKey) return;
    const recipientId = activeConv.user1_id === sessionUser.id ? activeConv.user2_id : activeConv.user1_id;
    setSending(true);
    setLoadError(null);
    try {
      const encryptedContent = await encryptMessage(inputText, [
        { userId: sessionUser.id, publicKey: ownPublicKey },
        { userId: recipientId, publicKey: recipientPublicKey },
      ]);
      const response = await fetch("/api/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: activeConvId, encrypted_content: encryptedContent }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error("Could not send the encrypted message.");
      setMessages((current) => [...current, { ...data.message, decrypted_content: inputText }]);
      setInputText("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not send the encrypted message.");
    } finally {
      setSending(false);
    }
  };

  const canSend = Boolean(recipientPublicKey && ownPublicKey && privateKey);

  return (
    <main style={{ height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <header style={{ padding: "1rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--glass-border)", background: "var(--glass-bg)", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Link href="/" style={{ textDecoration: "none", color: "inherit" }}><h1 style={{ fontSize: "1.25rem", fontWeight: "700" }}>Zyphor Chat</h1></Link>
          <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Encrypted messages</span>
        </div>
        <Link href="/dashboard" className="btn btn-secondary" style={{ padding: "0.5rem 1rem", border: "none", background: "transparent" }}><ArrowLeft size={16} /> Dashboard</Link>
      </header>

      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        <aside style={{ width: "320px", borderRight: "1px solid var(--glass-border)", background: "rgba(0,0,0,0.2)", display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "1rem", borderBottom: "1px solid var(--glass-border)" }}><h2 style={{ fontSize: "1.1rem", fontWeight: "600", margin: 0 }}>Conversations</h2></div>
          <div style={{ flex: 1, overflowY: "auto", padding: "0.5rem" }}>
            {initialConversations.length === 0 ? (
              <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-secondary)" }}><MessageSquare size={24} style={{ margin: "0 auto 1rem", opacity: 0.5 }} /><p style={{ fontSize: "0.9rem" }}>No conversations yet.</p></div>
            ) : initialConversations.map((conversation) => {
              const otherUser = conversation.user1_id === sessionUser.id ? conversation.user2 : conversation.user1;
              const selected = conversation.id === activeConvId;
              return (
                <button key={conversation.id} type="button" onClick={() => setActiveConvId(conversation.id)} aria-pressed={selected}
                  style={{ width: "100%", display: "flex", textAlign: "left", alignItems: "center", gap: "1rem", padding: "1rem", border: 0, borderRadius: "var(--radius-sm)", cursor: "pointer", background: selected ? "rgba(255,255,255,0.1)" : "transparent", color: "inherit" }}>
                  {otherUser.avatar ? <img src={otherUser.avatar} alt="" style={{ width: "40px", height: "40px", borderRadius: "50%", objectFit: "cover" }} /> : (
                    <div style={{ width: "40px", height: "40px", borderRadius: "50%", background: "var(--accent-purple)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "600" }}>{otherUser.name?.[0]?.toUpperCase() || "?"}</div>
                  )}
                  <span style={{ flex: 1, overflow: "hidden" }}><strong style={{ display: "block", whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" }}>{otherUser.name || "Unknown"}</strong><small style={{ color: "var(--text-secondary)" }}>Open conversation</small></span>
                </button>
              );
            })}
          </div>
        </aside>

        <section style={{ flex: 1, display: "flex", flexDirection: "column", background: "var(--bg-main)", minWidth: 0 }}>
          {!activeConvId ? (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "var(--text-secondary)", padding: "2rem", textAlign: "center" }}><Lock size={48} style={{ marginBottom: "1rem", opacity: 0.3 }} /><h2 style={{ fontSize: "1.5rem", color: "var(--text-primary)", marginBottom: "0.5rem" }}>Zyphor Chat</h2><p>Select a conversation to read or send encrypted messages.</p></div>
          ) : (
            <>
              <div style={{ padding: "1rem 2rem", borderBottom: "1px solid var(--glass-border)", display: "flex", alignItems: "center", gap: "1rem", background: "rgba(0,0,0,0.1)" }}>
                {activeUser?.avatar ? <img src={activeUser.avatar} alt="" style={{ width: "40px", height: "40px", borderRadius: "50%", objectFit: "cover" }} /> : <div style={{ width: "40px", height: "40px", borderRadius: "50%", background: "var(--accent-purple)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "600" }}>{activeUser?.name?.[0]?.toUpperCase() || "?"}</div>}
                <div><h3 style={{ margin: 0, fontSize: "1.1rem" }}>{activeUser?.name}</h3><span style={{ fontSize: "0.8rem", color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: "0.25rem" }}><Lock size={12} /> AES-GCM content with device keys</span></div>
              </div>
              <div aria-live="polite" style={{ flex: 1, padding: "2rem", overflowY: "auto", display: "flex", flexDirection: "column", gap: "1rem" }}>
                {loading ? <p style={{ textAlign: "center", color: "var(--text-secondary)" }}>Loading messages…</p> : null}
                {!loading && messages.length === 0 ? <p style={{ textAlign: "center", color: "var(--text-secondary)", margin: "auto" }}>This conversation has no stored messages.</p> : null}
                {messages.map((message) => {
                  const isMe = message.sender_id === sessionUser.id;
                  return <article key={message.id} style={{ alignSelf: isMe ? "flex-end" : "flex-start", maxWidth: "70%" }}>
                    <div style={{ background: isMe ? "var(--accent-blue)" : "rgba(255,255,255,0.1)", padding: "0.75rem 1rem", borderRadius: "1rem", borderBottomRightRadius: isMe ? "0.25rem" : "1rem", borderBottomLeftRadius: isMe ? "1rem" : "0.25rem" }}>
                      <p style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "0.95rem" }}>{message.decrypted_content ?? "Encrypted message; this device cannot decrypt it."}</p>
                    </div>
                    <time style={{ fontSize: "0.7rem", color: "var(--text-secondary)", display: "block", marginTop: "0.25rem", textAlign: isMe ? "right" : "left" }}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                  </article>;
                })}
              </div>
              {loadError ? <p role="alert" style={{ color: "#e74c3c", padding: "0 2rem" }}>{loadError} {!privateKey ? <Link href="/dashboard/setup-keys">Set up this device's key</Link> : null}</p> : null}
              <form onSubmit={handleSendMessage} style={{ padding: "1rem 2rem", borderTop: "1px solid var(--glass-border)", display: "flex", gap: "1rem" }}>
                <input type="text" value={inputText} onChange={(event) => setInputText(event.target.value)} placeholder={canSend ? "Type a message…" : "Register both device keys to send"} className="input-field" style={{ flex: 1, borderRadius: "2rem", padding: "0.75rem 1.5rem" }} disabled={!canSend || sending} />
                <button type="submit" className="btn btn-primary" aria-label="Send encrypted message" style={{ borderRadius: "50%", padding: 0, width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center" }} disabled={!inputText.trim() || !canSend || sending}><Send size={20} /></button>
              </form>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
