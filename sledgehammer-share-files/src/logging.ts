export function createLogger(name: string) {
  const out = (level: string) => (...a: unknown[]) => console.error(`[${name}] ${level}`, ...a);
  return { info: out("info"), warn: out("warn"), error: out("error"), debug: () => {} };
}
