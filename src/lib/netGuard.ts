// Which addresses a server-side fetch may reach. Used by the recipe-link
// import so a pasted URL can't make our server call internal services.

/** True for loopback, private, link-local, CGNAT, multicast and other non-public IPs. */
export function isPrivateIp(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const m = v4.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const x = ip.toLowerCase();
  if (x === "::" || x === "::1") return true;
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x) || x.startsWith("64:ff9b:") || x.startsWith("2001:db8");
}

/** Only plain http(s) URLs to normal host names or public IPs, default ports. */
export function urlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "That doesn't look like a link.";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "Only http(s) links work.";
  if (u.username || u.password) return "Links with a username/password aren't allowed.";
  if (u.port && u.port !== "80" && u.port !== "443") return "Only normal web links work.";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return "That address isn't a public website.";
  }
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) return "That address isn't a public website.";
  }
  return null;
}
