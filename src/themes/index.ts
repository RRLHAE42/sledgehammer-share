import { baseDesign } from "./base.js";
import { mono } from "./mono.js";
import type { SledgeTheme } from "./base.js";

export const themes = { base: baseDesign, mono } as const;
type ThemeKey = keyof typeof themes;

export function getTheme(key: string): SledgeTheme {
  const aliases: Record<string, ThemeKey> = { "SLEDGE:THEME=monochrome": "mono", monochrome: "mono", dark: "mono" };
  const resolved = aliases[key] ?? aliases[key.toLowerCase()];
  if (resolved) return themes[resolved];
  const match = (Object.keys(themes) as ThemeKey[]).find((k) => k.toLowerCase() === key.toLowerCase());
  return match ? themes[match] : themes.base;
}
