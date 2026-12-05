"use client";

import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useStore, writeStore } from "./local-store";
import type { Profile } from "./profile-types";

export { PROFILES, type Profile } from "./profile-types";

export const useProfile = () => useStore<Profile | null>("profile", null);

/** Picks a profile; the relocant's interface defaults to Russian. */
export function useChooseProfile() {
  const locale = useLocale();
  const router = useRouter();
  return (p: Profile) => {
    writeStore("profile", p);
    if (p === "relocant" && locale === "hy")
      router.replace("/", { locale: "ru" });
  };
}
