import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Roughcut — Step 1 spike",
  description: "Sandbox annotation feasibility spike",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
