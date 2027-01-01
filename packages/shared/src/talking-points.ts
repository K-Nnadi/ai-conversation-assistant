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
    return bullets.flatMap((line) => splitIntoPoints(line.replace(BULLET, "").trim()));
  }
  const points = splitIntoPoints(trimmed);
  return points.length > 0 ? points : [trimmed];
}

function splitIntoPoints(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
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
