"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "./ui/cn";

// Web Speech API: Chrome, Edge and Safari have it (prefixed); elsewhere the button is not shown.
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

const ctor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const SPEECH_LANG: Record<string, string> = {
  hy: "hy-AM",
  ru: "ru-RU",
  en: "en-US",
};
const noop = () => () => {};

/** Microphone button: dictated text is passed to `onText` as it is recognised. */
export default function VoiceButton({
  onText,
  className,
}: {
  onText: (text: string) => void;
  className?: string;
}) {
  const t = useTranslations("Voice");
  const locale = useLocale();
  const supported = useSyncExternalStore(
    noop,
    () => !!ctor(),
    () => false,
  );
  const [on, setOn] = useState(false);
  const rec = useRef<Recognition | null>(null);
  useEffect(() => () => rec.current?.stop(), []);
  if (!supported) return null;

  const toggle = () => {
    if (on) {
      rec.current?.stop();
      return;
    }
    const C = ctor();
    if (!C) return;
    const r = new C();
    r.lang = SPEECH_LANG[locale] ?? "hy-AM";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++)
        text += e.results[i][0].transcript;
      onText(text);
    };
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    rec.current = r;
    setOn(true);
    r.start();
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? t("stop") : t("start")}
      title={on ? t("stop") : t("start")}
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-[3px]",
        on ? "bg-danger text-white" : "text-muted hover:text-fg",
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}
