"use client";

import { useEffect, useState, useRef } from "react";
import { Shield, Zap, Download, Loader2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { withCsrfHeaders } from "@/lib/csrf-client";
import { DEFAULT_WEBRTC_ICE_SERVERS, fetchWebRtcIceConfiguration } from "@/lib/webrtc-ice-client";

export default function P2PReceiver() {
  const params = useParams();
  const channelId = params.id as string;
  
  const [status, setStatus] = useState("Initializing connection...");
  const [fileMeta, setFileMeta] = useState<{name: string, size: number, mime: string} | null>(null);
  const [progress, setProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState("");
  const [error, setError] = useState("");
  
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const receiveBufferRef = useRef<ArrayBuffer[]>([]);
  const receivedSizeRef = useRef(0);
  const fileMetaRef = useRef<{name: string, size: number, mime: string} | null>(null);
  const downloadUrlRef = useRef("");
  const transferCompleteRef = useRef(false);
  const transferFailedRef = useRef(false);

  useEffect(() => {
    if (!channelId) return;
    fileMetaRef.current = null;
    downloadUrlRef.current = "";
    transferCompleteRef.current = false;
    transferFailedRef.current = false;

    let pc = new RTCPeerConnection({ iceServers: DEFAULT_WEBRTC_ICE_SERVERS });
    peerConnectionRef.current = pc;
    const iceConfigurationPromise = fetchWebRtcIceConfiguration(channelId).catch((iceError) => {
      console.error("Unable to load TURN relay settings:", iceError);
      return { iceServers: DEFAULT_WEBRTC_ICE_SERVERS, relayConfigured: false };
    });
    let iceConfigurationApplied = false;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        transferFailedRef.current = true;
        setStatus("Connection failed");
        setError("The browsers could not connect. Configure a TURN relay for restrictive networks.");
      }
    };

    // Handle incoming data channel
    pc.ondatachannel = (event) => {
      const receiveChannel = event.channel;
      receiveChannel.binaryType = "arraybuffer";
      
      setStatus("Connected! Waiting for file metadata...");

      receiveChannel.onmessage = (e) => {
        if (typeof e.data === 'string') {
          try {
            const msg = JSON.parse(e.data);
            if (msg.type === 'metadata') {
              if (typeof msg.name !== "string" || !Number.isSafeInteger(msg.size) || msg.size < 0 || msg.size > 50 * 1024 * 1024 || typeof msg.mime !== "string") {
                throw new Error("The sender provided invalid file details.");
              }
              const metadata = { name: msg.name, size: msg.size, mime: msg.mime || "application/octet-stream" };
              fileMetaRef.current = metadata;
              setFileMeta(metadata);
              setStatus("Receiving file...");
              receiveBufferRef.current = [];
              receivedSizeRef.current = 0;
              transferCompleteRef.current = false;
              transferFailedRef.current = false;
              setProgress(0);
            } else if (msg.type === 'eof') {
              const metadata = fileMetaRef.current;
              if (!metadata || receivedSizeRef.current !== metadata.size) {
                throw new Error("The transfer ended before all file data arrived.");
              }
              const blob = new Blob(receiveBufferRef.current, { type: metadata.mime });
              const url = URL.createObjectURL(blob);
              downloadUrlRef.current = url;
              transferCompleteRef.current = true;
              setProgress(100);
              setDownloadUrl(url);
              setStatus("Ready to download");
            }
          } catch (err) {
            transferFailedRef.current = true;
            const message = err instanceof Error ? err.message : "The incoming transfer is invalid.";
            setError(message);
            setStatus("Transfer failed");
            receiveChannel.close();
          }
        } else {
          const metadata = fileMetaRef.current;
          if (!metadata || receivedSizeRef.current + e.data.byteLength > metadata.size) {
            transferFailedRef.current = true;
            setError("The sender transmitted unexpected file data.");
            setStatus("Transfer failed");
            receiveChannel.close();
            return;
          }
          receiveBufferRef.current.push(e.data);
          receivedSizeRef.current += e.data.byteLength;
          setProgress(metadata.size === 0 ? 100 : (receivedSizeRef.current / metadata.size) * 100);
        }
      };

      receiveChannel.onclose = () => {
        if (!transferCompleteRef.current && !transferFailedRef.current) {
           setStatus("Connection lost.");
           setError("The sender disconnected before the transfer finished.");
        }
      };
    };

    // Handle ICE candidates
    pc.onicecandidate = async (event) => {
      if (event.candidate) {
        await fetch("/api/webrtc/signal", {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            channelId,
            sender: "client",
            type: "candidate",
            data: event.candidate
          })
        });
      }
    };

    const seenSignalIds = new Set<string>();
    const pendingCandidates: RTCIceCandidateInit[] = [];
    let pollInFlight = false;
    
    // Start polling for Host's Offer
    const connectToHost = async () => {
      try {
        if (!iceConfigurationApplied) {
          const iceConfiguration = await iceConfigurationPromise;
          pc.setConfiguration({ iceServers: iceConfiguration.iceServers });
          iceConfigurationApplied = true;
          if (!iceConfiguration.relayConfigured) setStatus("No TURN relay is configured; trying a direct connection...");
        }

        const res = await fetch(`/api/webrtc/signal?channelId=${channelId}`);
        if (res.ok) {
          const { signals } = await res.json();
          for (const signal of signals) {
            if (seenSignalIds.has(signal.id)) continue;
            seenSignalIds.add(signal.id);
            
            if (signal.sender === "host") {
              if (signal.type === "offer" && pc.signalingState === "stable") {
                await pc.setRemoteDescription(new RTCSessionDescription(signal.data));
                for (const candidate of pendingCandidates.splice(0)) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate));
                }
                
                // Create Answer
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                
                // Send Answer
                await fetch("/api/webrtc/signal", {
                  method: "POST",
                  headers: withCsrfHeaders({ "Content-Type": "application/json" }),
                  body: JSON.stringify({
                    channelId,
                    sender: "client",
                    type: "answer",
                    data: answer
                  })
                });
                
                setStatus("Answer sent, waiting for connection...");
              } else if (signal.type === "candidate") {
                if (pc.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(signal.data));
                else pendingCandidates.push(signal.data as RTCIceCandidateInit);
              }
            }
          }
        }
      } catch (err) {
        console.error("Polling error:", err);
      } finally {
        pollInFlight = false;
      }
    };

    const pollInterval = setInterval(() => {
       if (pc.signalingState === "closed" || pc.connectionState === "connected" || pc.iceConnectionState === "connected" || transferCompleteRef.current || transferFailedRef.current) {
         clearInterval(pollInterval);
         return;
       }
       if (pollInFlight) return;
       pollInFlight = true;
       connectToHost();
    }, 2000);
    
    // Initial call
    pollInFlight = true;
    connectToHost();

    return () => {
      clearInterval(pollInterval);
      peerConnectionRef.current?.close();
      if (downloadUrlRef.current) {
         URL.revokeObjectURL(downloadUrlRef.current);
      }
    };
  }, [channelId]);


  return (
    <main style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header style={{ padding: "1.5rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <img src="/logo.png" alt="Zyphor Logo" style={{ height: "32px", width: "auto" }} />
          <h1 style={{ fontSize: "1.25rem", fontWeight: "700", letterSpacing: "-0.5px" }}>Zyphor</h1>
        </div>
        <nav style={{ display: "flex", gap: "1rem" }}>
          <Link href="/" className="btn btn-secondary">Go to Home</Link>
        </nav>
      </header>

      <section style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "2rem", textAlign: "center" }}>
        <h2 className="title-gradient" style={{ fontSize: "3rem", fontWeight: "800", marginBottom: "1rem", lineHeight: "1.1", maxWidth: "800px" }}>
          Live P2P Transfer
        </h2>
        <p style={{ color: "var(--text-secondary)", fontSize: "1.2rem", maxWidth: "600px", marginBottom: "3rem" }}>
          Direct peer-to-peer connection. The sender must keep their tab open.
        </p>

        <div className="glass-panel" style={{ width: "100%", maxWidth: "500px", padding: "2.5rem", borderRadius: "var(--radius-lg)" }}>
          {error ? (
             <div style={{ color: "#ef4444" }}>
               <h3 style={{ fontSize: "1.25rem", fontWeight: "600", marginBottom: "0.5rem" }}>Transfer Failed</h3>
               <p>{error}</p>
             </div>
          ) : downloadUrl ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", alignItems: "center" }}>
              <Zap style={{ color: "#10b981" }} size={48} />
              <h3 style={{ fontSize: "1.5rem", fontWeight: "600" }}>Transfer Complete!</h3>
              
              {fileMeta && (
                <div style={{ background: "rgba(0,0,0,0.2)", padding: "1rem", borderRadius: "8px", width: "100%", textAlign: "left" }}>
                  <p style={{ fontWeight: "600", marginBottom: "0.25rem" }}>{fileMeta.name}</p>
                  <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", margin: 0 }}>
                    {(fileMeta.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
              )}

              <a 
                href={downloadUrl} 
                download={fileMeta?.name || "downloaded-file"}
                className="btn btn-primary"
                style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}
              >
                <Download size={18} /> Download File
              </a>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", alignItems: "center" }}>
              <Loader2 className="animate-spin" style={{ color: "var(--accent-blue)" }} size={48} />
              <h3 style={{ fontSize: "1.25rem", fontWeight: "600" }}>{status}</h3>
              
              {fileMeta && (
                <div style={{ width: "100%", textAlign: "left", marginTop: "1rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                    <span style={{ fontSize: "0.9rem", fontWeight: "600" }}>{fileMeta.name}</span>
                    <span style={{ fontSize: "0.9rem", color: "var(--accent-blue)" }}>{Math.round(progress)}%</span>
                  </div>
                  <div style={{ width: "100%", height: "8px", background: "var(--glass-border)", borderRadius: "4px", overflow: "hidden" }}>
                    <div style={{ width: `${progress}%`, height: "100%", background: "var(--accent-gradient)", transition: "width 0.1s linear" }}></div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
