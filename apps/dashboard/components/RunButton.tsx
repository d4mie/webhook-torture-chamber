"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { IconAlert, IconPlay, IconSpinner } from "./Icons";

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
    <div className="run">
      <button
        className="btn btn-primary press"
        type="button"
        onClick={onClick}
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        title={disabled ? "Start both handlers first" : undefined}
      >
        {pending ? <IconSpinner size={15} /> : <IconPlay size={13} />}
        <span>Run both handlers</span>
      </button>
      <p className="run-status" aria-live="polite">
        {pending ? "Running the chamber… about ten seconds." : ""}
      </p>
      {error ? (
        <div className="banner banner-neg" role="alert">
          <IconAlert size={16} />
          <div>
            <strong>The run did not finish</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
