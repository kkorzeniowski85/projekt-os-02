import type { Metadata } from "next";

/** Tytuł karty — strona jest komponentem klienckim bez metadanych. */
export const metadata: Metadata = { title: "Minutes to the hour" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
