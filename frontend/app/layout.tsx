import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";

import { WalletProvider } from "@/components/wallet-context";
import "./globals.css";

// Titles and amounts keep Adelanto's own voice; everything else is set in a
// plain, round face that reads like an app.
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Adelanto", template: "%s · Adelanto" },
  description:
    "Comprá créditos en los comercios de tu barrio y llevate más. Si el comercio cierra, lo que no se le liberó vuelve a vos.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  // The tab bar at the bottom of a phone clears the home indicator itself.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" className={`${bricolage.variable} ${figtree.variable} antialiased`}>
      <body className="flex min-h-screen flex-col bg-surface font-body-md text-body-md text-on-surface">
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
