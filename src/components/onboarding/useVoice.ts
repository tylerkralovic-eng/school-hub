"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Read-aloud (speechSynthesis) and dictation (SpeechRecognition), both built into the browser.
 * `dictate` keeps listening through pauses (phones end a session after a short silence, so it
 * quietly restarts) until `stop` is called; `listen` is the simple one-shot toggle.
 */
export function useVoice() {
  const [speakOn, setSpeakOn] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const wantRef = useRef(false);

  useEffect(() => {
    try { setSpeakOn(localStorage.getItem("sh_speak") !== "0"); } catch {}
    const w = window as unknown as Record<string, unknown>;
    setCanListen(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => { wantRef.current = false; recRef.current?.abort?.(); window.speechSynthesis?.cancel(); };
  }, []);

  const toggleSpeak = useCallback(() => {
    setSpeakOn((v) => {
      try { localStorage.setItem("sh_speak", v ? "0" : "1"); } catch {}
      if (v) { window.speechSynthesis?.cancel(); setSpeaking(false); }
      return !v;
    });
  }, []);

  const speak = useCallback((text: string, force = false) => {
    if ((!speakOn && !force) || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices().filter((v) => v.lang?.startsWith("en"));
    u.voice = PREFERRED.map((n) => voices.find((v) => v.name.includes(n))).find(Boolean) ?? voices.find((v) => v.lang === "en-US") ?? null;
    u.rate = 1.02;
    u.onstart = () => setSpeaking(true);
    u.onend = u.onerror = () => setSpeaking(false);
    synth.speak(u);
  }, [speakOn]);

  const Rec = () => {
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition;
  };

  /** Keep listening (through pauses) until stop(). onText gets the whole answer so far. */
  const dictate = useCallback((onText: (t: string) => void, base = "") => {
    const R = Rec();
    if (!R) return;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    wantRef.current = true;
    let kept = base.trim();
    const run = () => {
      const rec = new R();
      rec.lang = navigator.language?.startsWith("en") ? navigator.language : "en-US";
      rec.interimResults = true;
      rec.continuous = true;
      let session = "";
      rec.onresult = (e) => {
        session = Array.from(e.results).map((r) => r[0].transcript).join(" ").replace(/\s+/g, " ").trim();
        onText([kept, session].filter(Boolean).join(" "));
      };
      rec.onend = () => {
        kept = [kept, session].filter(Boolean).join(" ");
        if (wantRef.current) { try { run(); return; } catch {} }
        setListening(false);
      };
      rec.onerror = (e) => { if (e?.error === "not-allowed" || e?.error === "service-not-allowed") { wantRef.current = false; setListening(false); } };
      recRef.current = rec;
      rec.start();
    };
    setListening(true);
    try { run(); } catch { wantRef.current = false; setListening(false); }
  }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    recRef.current?.stop();
    setListening(false);
  }, []);

  /** One-shot toggle, for small dictation buttons. */
  const listen = useCallback((onText: (t: string) => void) => {
    const R = Rec();
    if (!R) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec = new R();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => onText(Array.from(e.results).map((r) => r[0].transcript).join(" "));
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    window.speechSynthesis?.cancel();
    setListening(true);
    rec.start();
  }, [listening]);

  return { speakOn, toggleSpeak, speak, speaking, canListen, listening, listen, dictate, stop };
}

const PREFERRED = ["Samantha", "Ava", "Allison", "Google US English", "Microsoft Aria", "Microsoft Jenny", "Karen", "Serena"];

interface SpeechRec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: (e?: { error?: string }) => void;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}
