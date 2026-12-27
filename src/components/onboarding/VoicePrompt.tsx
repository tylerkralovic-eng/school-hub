"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { MicIcon } from "@/components/onboarding/MicIcon";
import { useVoice } from "@/components/onboarding/useVoice";
import { buttonClass } from "@/components/ui";

/**
 * One spoken question. Tap the mic (or hold it, walkie-talkie style), talk, tap again.
 * The answer shows as you speak and can be fixed by typing before it's sent.
 */
export function VoicePrompt({ eyebrow, question, hint, onSubmit, busy, busyText = "Got it — one moment…", error, skipLabel, onSkip, minLength = 3, initial = "", fill = true }: {
  eyebrow?: string;
  question: string;
  hint?: string;
  onSubmit: (text: string) => void;
  busy?: boolean;
  busyText?: string;
  error?: string | null;
  skipLabel?: string;
  onSkip?: () => void;
  minLength?: number;
  /** Text to start from (e.g. when going back to fix an answer). */
  initial?: string;
  /** Fill the screen (setup) or sit inside a page. */
  fill?: boolean;
}) {
  const voice = useVoice();
  const [text, setText] = useState(initial);
  const [typing, setTyping] = useState(false);
  const pressedAt = useRef(0);
  const area = useRef<HTMLTextAreaElement>(null);

  // Read the question aloud when it appears (if the browser allows it without a tap).
  useEffect(() => {
    const t = setTimeout(() => voice.speak(question), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  const startTalking = () => { setTyping(false); voice.dictate(setText, text); };
  const onDown = () => { pressedAt.current = Date.now(); if (!voice.listening) startTalking(); else voice.stop(); };
  // Held for a while = push-to-talk: letting go stops. A quick tap leaves it listening.
  const onUp = () => { if (voice.listening && Date.now() - pressedAt.current > 700) voice.stop(); };
  const ready = text.trim().length >= minLength && !busy;
  const submit = () => { voice.stop(); if (ready) onSubmit(text.trim()); };

  return (
    <div className={fill ? "flex min-h-[calc(100dvh-64px)] flex-col px-6 pb-[max(env(safe-area-inset-bottom),20px)]" : "flex flex-col"}>
      <div className={fill ? "pt-6" : ""}>
        {eyebrow && <p className="text-sm font-bold uppercase tracking-wider text-sage">{eyebrow}</p>}
        <h1 className="mt-2 text-[28px] font-bold leading-tight tracking-tight text-ink">{question}</h1>
        <button type="button" onClick={() => (voice.speaking ? window.speechSynthesis?.cancel() : voice.speak(question, true))} className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-mist px-3 py-1.5 text-sm font-semibold text-forest">
          <Icon name="megaphone" className="h-4 w-4" />{voice.speaking ? "Stop" : "Hear it"}
        </button>
      </div>

      <div className={`mt-6 ${fill ? "flex-1" : "min-h-32"}`}>
        {busy ? (
          <p className="flex items-center gap-3 text-[19px] text-muted"><span className="h-5 w-5 animate-spin rounded-full border-[3px] border-mist border-t-forest" aria-hidden="true" />{busyText}</p>
        ) : text || typing || !voice.canListen ? (
          <div>
            <label htmlFor="voice-answer" className="sr-only">Your answer</label>
            <textarea
              id="voice-answer" ref={area} value={text} onChange={(e) => setText(e.target.value)} rows={5} autoFocus={typing}
              readOnly={voice.listening}
              placeholder="Type your answer"
              className="w-full resize-none border-0 bg-transparent p-0 text-[21px] leading-relaxed text-ink outline-none placeholder:text-muted/60"
            />
            {voice.listening && <p className="text-sm font-semibold text-forest">Listening… tap the mic when you&apos;re done.</p>}
          </div>
        ) : (
          hint && <p className="text-[17px] leading-relaxed text-muted">{hint}</p>
        )}
        {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[15px] text-rose-800">{error}</p>}
      </div>

      {!busy && (
        <div className="flex flex-col items-center gap-4 pt-4">
          {voice.canListen ? (
            <>
              <button
                type="button"
                onPointerDown={onDown}
                onPointerUp={onUp}
                onPointerLeave={onUp}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={voice.listening ? "Stop talking" : "Tap to talk"}
                aria-pressed={voice.listening}
                className={`relative flex h-24 w-24 touch-none select-none items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-95 ${voice.listening ? "bg-lime text-forest" : "bg-forest"}`}
              >
                {voice.listening && <span className="absolute inset-0 animate-ping rounded-full bg-lime/60" aria-hidden="true" />}
                <span className="relative scale-150"><MicIcon /></span>
              </button>
              <p className="text-sm text-muted">{voice.listening ? "Talk as long as you like" : text ? "Tap to add more" : "Tap to talk, or hold it down"}</p>
            </>
          ) : (
            <p className="text-center text-sm text-muted">Tip: tap the microphone on your keyboard to talk instead of typing.</p>
          )}

          <div className="flex w-full gap-2">
            {text ? (
              <button type="button" onClick={() => { voice.stop(); setText(""); }} className={buttonClass.secondary}>Start over</button>
            ) : (
              <button type="button" onClick={() => { voice.stop(); setTyping(true); setTimeout(() => area.current?.focus(), 50); }} className={buttonClass.secondary}>Type instead</button>
            )}
            <button type="button" disabled={!ready} onClick={submit} className={`${buttonClass.primary} flex-1 !py-3.5 text-base`}>
              Done <Icon name="chevronRight" className="h-5 w-5" strokeWidth={2.5} />
            </button>
          </div>
          {onSkip && <button type="button" onClick={() => { voice.stop(); onSkip(); }} className="text-sm font-semibold text-muted underline">{skipLabel ?? "Skip"}</button>}
        </div>
      )}
    </div>
  );
}
