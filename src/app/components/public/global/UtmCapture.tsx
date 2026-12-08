"use client";

import { useEffect } from "react";
import { captureUtm } from "@/lib/site/utm";

/** Guarda as UTMs do link de campanha com que o visitante entrou (ver `src/lib/site/utm.ts`). */
export default function UtmCapture() {
  useEffect(() => {
    captureUtm(window.location.search);
  }, []);
  return null;
}
