"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RunButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/runs", { method: "POST" });
      const body = (await response.json()) as { id?: string; error?: string };
      if (!response.ok || !body.id) {
        setError(body.error ?? "The run did not finish.");
        setPending(false);
        return;
      }
      router.push(`/reports/${body.id}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The run did not finish.");
      setPending(false);
    }
  }

  return (
    <div>
      <button className="run press" type="button" onClick={onClick} disabled={disabled || pending}>
        {pending ? "Running the chamber…" : "Run both handlers"}
      </button>
      {error ? <p className="run-error">{error}</p> : null}
    </div>
  );
}
