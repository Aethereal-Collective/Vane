import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Turns typed or pasted text into a plain decimal. "1,000" and "1,234.56" keep their value;
 * a lone comma that cannot be a thousands separator ("1,5", "0,125") is a decimal point.
 */
export function cleanAmountInput(raw: string): string {
  let s = raw.replace(/[^0-9.,]/g, "");
  if (s.includes(".") && s.includes(",")) {
    s = s.lastIndexOf(".") > s.lastIndexOf(",") ? s.replace(/,/g, "") : s.replace(/\./g, "");
  } else if (/^[1-9]\d{0,2}(,\d{3})+$/.test(s)) {
    s = s.replace(/,/g, "");
  }
  const [head, ...rest] = s.replace(/,/g, ".").split(".");
  return rest.length > 0 ? `${head}.${rest.join("")}` : head;
}
