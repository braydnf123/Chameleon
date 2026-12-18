import type { Metadata } from "next";
import { Luckiest_Guy, Nunito, Silkscreen } from "next/font/google";
import "./globals.css";

const body = Nunito({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-body",
});

const pixel = Silkscreen({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-pixel",
});

const display = Luckiest_Guy({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: "Chameleon",
  description: "Host and player screens for Chameleon.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${pixel.variable} ${display.variable}`}>
      <body className={body.className}>{children}</body>
    </html>
  );
}
