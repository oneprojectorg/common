/** Arabic-Indic, Extended Arabic-Indic (Persian) and Bengali digits to Latin. */
export function toLatinDigits(text: string) {
  return text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
}
