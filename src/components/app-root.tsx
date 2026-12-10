"use client";

import { useStudio } from "./use-studio";
import Studio from "./studio";

/** Geçici (yalnız klasik kabuk): sonraki commit yeni kabuğu ekler. */
export default function AppRoot() {
  const s = useStudio();
  return <Studio s={s} />;
}
