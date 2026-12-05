"use client";

import { useState } from "react";

import { IconCheck, IconCopy } from "./Icons";

/** A command in mono that copies itself. Clipboard only, no network. */
export function CopyChip({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="chip">
      <span className="chip-prompt" aria-hidden="true">
        $
      </span>
      <code className="mono copyable">{command}</code>
      <button type="button" className="chip-copy press" onClick={copy} aria-label={`Copy ${command}`}>
        {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}

/** Small copy button for code blocks. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button type="button" className="code-copy press" onClick={copy} aria-label={`Copy ${label}`}>
      {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}
