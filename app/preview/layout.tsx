import { notFound } from "next/navigation";

// Server Component (no "use client"). The /preview QA harness is dev-only: calling
// notFound() here, on the server, makes a production build answer a real HTTP 404.
// The check in page.tsx runs in a client component, which renders the 404 UI but
// still responds with 200.
export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
