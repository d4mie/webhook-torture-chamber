/** Format integer kobo as naira. Deterministic, no locale tables. */
export function formatNaira(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}₦${grouped}.${frac}`;
}

export function signedSum(legs: readonly { direction: "debit" | "credit"; amountMinor: number }[]): number {
  let total = 0;
  for (const leg of legs) {
    total += leg.direction === "debit" ? leg.amountMinor : -leg.amountMinor;
  }
  return total;
}

export function merchantBalance(
  legs: readonly { account: string; direction: "debit" | "credit"; amountMinor: number }[],
): number {
  let total = 0;
  for (const leg of legs) {
    if (leg.account !== "merchant_payable") continue;
    total += leg.direction === "credit" ? leg.amountMinor : -leg.amountMinor;
  }
  return total;
}
