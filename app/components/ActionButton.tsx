"use client";
import { motion } from "framer-motion";

export type ActionType = "primary" | "secondary" | "destructive" | "hidden";
export type ButtonState = "idle" | "loading" | "success" | "error";

export interface ActionButtonProps {
  type: ActionType;
  label: string;
  icon?: string;
  onClick?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  state?: ButtonState;
  loading?: boolean;
  hidden?: boolean;
  fullWidth?: boolean;
  size?: "sm" | "md" | "lg";
}

export function ActionButton({
  type,
  label,
  icon,
  onClick,
  disabled = false,
  disabledReason,
  state = "idle",
  loading = false,
  hidden = false,
  fullWidth = false,
  size = "md",
}: ActionButtonProps) {
  if (hidden) return null;

  const isDisabled = disabled || state === "loading";

  // Color schemes per type
  const getStyles = () => {
    switch (type) {
      case "primary":
        return {
          base: "bg-violet-500 text-white hover:bg-violet-600 active:bg-violet-700",
          disabled: "bg-gray-600 text-gray-300 cursor-not-allowed opacity-50",
          loading: "bg-violet-400",
        };
      case "secondary":
        return {
          base: "bg-white/5 text-text-muted hover:bg-white/10 active:bg-white/15",
          disabled: "bg-white/2 text-text-muted/50 cursor-not-allowed opacity-40",
          loading: "bg-white/8",
        };
      case "destructive":
        return {
          base: "bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/20",
          disabled: "bg-red-500/5 text-red-300/40 cursor-not-allowed border-red-500/10",
          loading: "bg-red-500/10",
        };
      default:
        return {
          base: "bg-white/5 text-text-muted",
          disabled: "bg-white/2 text-text-muted/50",
          loading: "bg-white/8",
        };
    }
  };

  const styles = getStyles();
  const sizeClasses = {
    sm: "px-2 py-1.5 text-xs",
    md: "px-4 py-2.5 text-sm",
    lg: "px-6 py-3 text-base",
  };

  const widthClass = fullWidth ? "w-full" : "";

  return (
    <div className="flex flex-col gap-1">
      {/* Disabled reason tooltip */}
      {isDisabled && disabledReason && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/20 rounded px-2 py-1.5 flex items-center gap-1.5"
        >
          <span>⚠️</span>
          <span>{disabledReason}</span>
        </motion.div>
      )}

      {/* Button */}
      <motion.button
        onClick={onClick}
        disabled={isDisabled}
        whileTap={!isDisabled ? { scale: 0.96 } : {}}
        className={`
          relative font-medium transition-all duration-150 outline-none
          focus-visible:ring-2 focus-visible:ring-white/30
          rounded-md flex items-center justify-center gap-2
          ${sizeClasses[size]} ${widthClass}
          ${isDisabled ? styles.disabled : styles.base}
          ${loading ? styles.loading : ""}
        `}
      >
        {/* Content */}
        <motion.div
          key={`content-${state}`}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.15 }}
          className="flex items-center gap-2"
        >
          {state === "loading" && (
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
              className="w-4 h-4"
            >
              ⏳
            </motion.div>
          )}

          {state === "success" && <span className="text-lg">✓</span>}

          {state === "error" && <span className="text-lg">✕</span>}

          {state === "idle" && icon && <span className="text-base">{icon}</span>}

          <span>{label}</span>
        </motion.div>
      </motion.button>
    </div>
  );
}
