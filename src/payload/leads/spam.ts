/**
 * Cold-pitch filter for website leads. Sales outreach sent through the contact forms (investors offering to
 * "partner with one agency", "back agencies privately, no equity", SEO and web-design offers…) is still saved,
 * but as status "spam", without the team alert email or Sheets row, so a real enquiry is never lost.
 *
 * Each signal adds to a score; a lead needs two (or one strong one) to count as spam, so a genuine buyer who
 * happens to mention a family office is not caught by that phrase alone.
 */
const SIGNALS: { re: RegExp; weight: number }[] = [
  // Investor / "partner with your agency" pitches.
  { re: /\bfamily office\b/i, weight: 1 },
  { re: /\blooking for (?:one|a|an) (?:real estate )?(?:agency |brokerage |company |firm |team )?to partner\b/i, weight: 1 },
  { re: /\b(?:back|fund|finance|invest in|acquire|partner with) (?:real estate |property )?(?:agencies|agency owners|brokerages)\b/i, weight: 2 },
  { re: /\bno equity\b/i, weight: 1 },
  { re: /\bmy partners and i\b/i, weight: 1 },
  { re: /\byours looked like a (?:good )?fit\b/i, weight: 1 },
  // Marketing-service pitches.
  { re: /\b(?:seo services?|backlinks?|first page of google|google ranking|web ?design services?|website redesign|lead generation services?|appointment setting)\b/i, weight: 2 },
];

/** Throwaway sending domains these campaigns rotate through: a sub-address on a bare .co domain (team.example.co). */
const THROWAWAY_EMAIL = /@[^@\s]+\.[^@\s.]+\.co$/i;

export function spamScore({ message, email }: { message?: string; email?: string }) {
  const text = message ?? '';
  let score = SIGNALS.reduce((s, { re, weight }) => s + (re.test(text) ? weight : 0), 0);
  if (email && THROWAWAY_EMAIL.test(email)) score += 1;
  return score;
}

export const looksLikeSpam = (lead: { message?: string; email?: string }) => spamScore(lead) >= 2;
