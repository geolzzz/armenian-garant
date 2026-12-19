"use client";

export interface FeedbackBody {
  kind: "error" | "useful";
  target?: string | null;
  vote?: boolean | null;
  message?: string;
  quote?: string | null;
}

/** Sends feedback for the current page; resolves to false when it was not stored. */
export async function sendFeedback(body: FeedbackBody): Promise<boolean> {
  try {
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...body,
        page: location.pathname,
        locale: document.documentElement.lang,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
