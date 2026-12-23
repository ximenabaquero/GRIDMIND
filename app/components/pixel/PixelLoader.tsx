/** Three squares that blink one after another: the "loading" of the pixel kit. Decorative:
 *  say what is loading in text (sr-only if need be). Still under prefers-reduced-motion. */
export function PixelLoader({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-flex gap-1 ${className}`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="pixel-blink block size-2 bg-current" style={{ animationDelay: `${i * 0.2}s` }} />
      ))}
    </span>
  );
}
