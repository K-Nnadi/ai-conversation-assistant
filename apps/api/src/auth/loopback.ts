export function normalizeAddress(address: string | undefined): string {
  return (address ?? "").trim().toLowerCase().replace(/^::ffff:/, "");
}

export function isLoopbackAddress(address: string | undefined): boolean {
  const host = normalizeAddress(address);
  return (
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "localhost" ||
    host.startsWith("127.")
  );
}

export function isLoopbackHost(host: string | undefined): boolean {
  const value = (host ?? "").trim().toLowerCase();
  return value === "localhost" || isLoopbackAddress(value);
}

export function readSocketAddress(request: {
  raw?: { socket?: { remoteAddress?: string } };
  socket?: { remoteAddress?: string };
  ip?: string;
}): string {
  return (
    request.raw?.socket?.remoteAddress ??
    request.socket?.remoteAddress ??
    request.ip ??
    ""
  );
}
