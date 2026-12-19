import { connection } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import SelectionTranslate from "./SelectionTranslate";

/** Mounts the selection popup only when a model is configured; checked per request, not at build. */
export default async function SelectionTranslateGate() {
  await connection();
  return aiConfigured("translate") ? <SelectionTranslate /> : null;
}
