"use client";

import { useEffect } from "react";
import { startAccount } from "@/lib/client/account";

/** Asks who is logged in and syncs the stores with the account, once per page load. */
export default function AccountSync() {
  useEffect(() => {
    void startAccount();
  }, []);
  return null;
}
