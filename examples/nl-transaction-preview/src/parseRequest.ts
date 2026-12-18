/** A structured payment intent extracted from free text. */
export interface PaymentIntent {
  amount: string;
  assetCode: string;
  destination: string;
  memo?: string;
}

const ADDRESS = /\bG[A-Z2-7]{55}\b/;

/**
 * Deliberately simple, deterministic parser: "send 10 XLM to G... memo thanks".
 * Swap this for an LLM call if you like — the important part is that its output is only ever a
 * *proposal* that the preview step below shows to a human.
 */
export function parseRequest(text: string): PaymentIntent {
  const destination = text.match(ADDRESS)?.[0];
  if (!destination) throw new Error("Could not find a destination address (G...).");
  const rest = text.replace(ADDRESS, " ");
  const amt = rest.match(/(\d+(?:\.\d{1,7})?)\s*([A-Za-z]{2,12})?/);
  if (!amt) throw new Error("Could not find an amount.");
  const word = amt[2]?.toUpperCase();
  if (word && !["XLM", "LUMEN", "LUMENS", "TO", "FROM", "MEMO"].includes(word)) {
    throw new Error("This example only builds native XLM payments.");
  }
  const code = "XLM";
  const memo = text.match(/memo\s+(.{1,28})$/i)?.[1]?.trim();
  return { amount: amt[1], assetCode: code, destination, memo };
}
