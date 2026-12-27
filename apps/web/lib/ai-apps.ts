/** Helpers for the AI apps that people connect to the CRM (MCP). */

/** The database refuses a session without the second step, and Supabase gives apps no other. */
export const TWO_STEPS =
  "Your account uses two-step sign-in. An AI app can't take the second step, so it can't work with this account.";

/**
 * Where an app sends the answer, in words a person can judge. The app chose its own name, so the
 * address is the only thing here that can't be made up.
 */
export function goesTo(redirect: string): { name: string; onThisComputer: boolean } | null {
  let url: URL;
  try {
    url = new URL(redirect);
  } catch {
    return null;
  }
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    return { name: "a program on this computer", onThisComputer: true };
  }
  if (url.protocol === "https:") return { name: url.hostname, onThisComputer: false };
  // Programs such as editors register an address of their own, like cursor://.
  if (url.protocol === "http:") return null;
  return { name: `the program that opens ${url.protocol}//`, onThisComputer: true };
}

/** The addresses that are safe to send the browser to afterwards. Never script or data. */
export function safeToOpen(redirect: string): boolean {
  try {
    const { protocol } = new URL(redirect);
    return !["javascript:", "data:", "vbscript:", "blob:", "file:"].includes(protocol);
  } catch {
    return false;
  }
}
