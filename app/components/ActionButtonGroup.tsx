"use client";
import { ReactNode } from "react";

export interface ActionButtonGroupProps {
  children: ReactNode;
  layout?: "horizontal" | "vertical";
  constraintMessage?: string;
}

export function ActionButtonGroup({
  children,
  layout = "horizontal",
  constraintMessage,
}: ActionButtonGroupProps) {
  return (
    <div className="flex flex-col gap-2 pt-2 border-t border-white/10">
      {/* Top-level constraint message (above all buttons) */}
      {constraintMessage && (
        <div className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/20 rounded px-2 py-1.5 flex items-center gap-1.5">
          <span>⚠️</span>
          <span>{constraintMessage}</span>
        </div>
      )}

      {/* Button layout */}
      <div
        className={`flex ${layout === "horizontal" ? "gap-2 flex-row" : "gap-2 flex-col"}`}
      >
        {children}
      </div>
    </div>
  );
}
