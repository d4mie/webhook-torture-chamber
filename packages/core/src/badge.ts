import { countScenarios } from "./chamber.js";
import type { Report } from "./types.js";

export interface BadgeCounts {
  passed: number;
  failed: number;
  scored: number;
}

export function badgeCounts(report: Report, handlerName?: string): BadgeCounts {
  const name = handlerName ?? report.handlers[0]?.handler;
  const handler = report.handlers.find((item) => item.handler === name);
  const counts = countScenarios(handler?.providers.flatMap((provider) => provider.scenarios) ?? []);
  return { passed: counts.passed, failed: counts.failed, scored: counts.passed + counts.failed };
}

/** shields.io endpoint schema. https://shields.io/endpoint */
export function shieldsBadge(counts: BadgeCounts): { schemaVersion: 1; label: string; message: string; color: string } {
  const failing = counts.failed > 0;
  return {
    schemaVersion: 1,
    label: "webhook torture",
    message: failing ? `${counts.failed} failing` : counts.scored === 0 ? "no verified checks" : `${counts.passed} of ${counts.scored}`,
    color: failing ? "red" : counts.scored === 0 ? "yellow" : "brightgreen",
  };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A small SVG badge. No external request. */
export function badgeSvg(counts: BadgeCounts): string {
  const badge = shieldsBadge(counts);
  const color = badge.color === "red" ? "#c0392b" : badge.color === "yellow" ? "#b8860b" : "#2e7d32";
  const label = "webhook torture";
  const message = badge.message;
  const labelWidth = 118;
  const messageWidth = Math.max(72, message.length * 7 + 16);
  const width = labelWidth + messageWidth;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${escapeXml(`${label}: ${message}`)}">
  <title>${escapeXml(`${label}: ${message}`)}</title>
  <rect width="${labelWidth}" height="20" fill="#3d3d3d"/>
  <rect x="${labelWidth}" width="${messageWidth}" height="20" fill="${color}"/>
  <text x="${labelWidth / 2}" y="14" text-anchor="middle" fill="#fff" font-family="Verdana, DejaVu Sans, sans-serif" font-size="11">${escapeXml(label)}</text>
  <text x="${labelWidth + messageWidth / 2}" y="14" text-anchor="middle" fill="#fff" font-family="Verdana, DejaVu Sans, sans-serif" font-size="11">${escapeXml(message)}</text>
</svg>
`;
}
