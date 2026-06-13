import { generate } from "otp-generator";

class Helpers {
  // ─── OTP ────────────────────────────────────────────────────────────────────
  public static generateOtp = (): number =>
    Number(
      generate(4, {
        digits: true,
        lowerCaseAlphabets: false,
        upperCaseAlphabets: false,
        specialChars: false,
      }),
    );

  // ─── String utils ────────────────────────────────────────────────────────────
  public static strToLower = (str: string): string => str.toLowerCase();

  public static capitalizeFirstLetter(text: string): string {
    if (!text) return text;
    return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  }

  public static toTitleCase(text: string): string {
    return text
      .toLowerCase()
      .split(" ")
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }

  // ─── Ticket number ───────────────────────────────────────────────────────────
  // Generates a human-readable ticket number: TCK-YYYY-NNNNN
  // The sequence number is zero-padded to 5 digits.
  // Pass the current total ticket count (before insert) as `sequence`.
  //

}

export default Helpers;
