import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  cleanText,
  darEsSalaamToday,
  isEmail,
  randomReference,
  sha256,
} from "./submission.ts";

Deno.test("cleanText removes control characters and trims", () => {
  assertEquals(cleanText("  Safari\u0000 Tour  ", 100), "Safari Tour");
});

Deno.test("isEmail validates basic email shape", () => {
  assertEquals(isEmail("guest@example.com"), true);
  assertEquals(isEmail("not-an-email"), false);
});

Deno.test("Dar es Salaam date is YYYY-MM-DD", () => {
  assertEquals(/^\d{4}-\d{2}-\d{2}$/.test(darEsSalaamToday()), true);
});

Deno.test("booking reference is unique-shaped", () => {
  const value = randomReference(2026);
  assertEquals(/^TT-2026-[A-Z0-9]{6}$/.test(value), true);
});

Deno.test("sha256 is deterministic", async () => {
  assertEquals(await sha256("test"), await sha256("test"));
  assertEquals((await sha256("test")).length, 64);
});
