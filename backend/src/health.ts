/** Formatting for /health, kept apart from the controller so it is tested without a server. */

/** "12m 5s" for a number of seconds; hours are shown as minutes. */
export function formatUptime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

/** Whole mebibytes, e.g. "48MB". */
export function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))}MB`;
}

export function formatMemory(usage: NodeJS.MemoryUsage) {
  return {
    rss: formatMegabytes(usage.rss),
    heapTotal: formatMegabytes(usage.heapTotal),
    heapUsed: formatMegabytes(usage.heapUsed),
    external: formatMegabytes(usage.external),
  };
}
