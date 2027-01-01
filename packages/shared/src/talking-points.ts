const BULLET = /^(?:[-*•]|\d+[.)])\s+/;

export function talkingPointsFromAnswer(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const bullets = lines.filter((line) => BULLET.test(line));
  if (bullets.length >= 2 || (bullets.length === lines.length && bullets.length > 0)) {
    return bullets
      .map((line) => line.replace(BULLET, "").trim())
      .filter(Boolean);
  }
  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (sentences.length >= 2 && sentences.length <= 6) {
    return sentences;
  }
  return [trimmed];
}

export function proseFromAnswer(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return "";
  }
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const bullets = lines.filter((line) => BULLET.test(line));
  if (bullets.length >= 2 || (bullets.length === lines.length && bullets.length > 0)) {
    return bullets
      .map((line) => line.replace(BULLET, "").trim())
      .filter(Boolean)
      .join(" ");
  }
  return trimmed;
}
