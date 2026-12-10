import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lectura Spanish Reader",
  description: "Read Spanish naturally with contextual and word-by-word English translations.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
