import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Open_Sans } from "next/font/google";

import { BilleteraProvider } from "@/components/billetera-contexto";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Adelanto", template: "%s · Adelanto" },
  description:
    "Comprá créditos en los comercios de tu barrio y llevate más. Si el comercio cierra, lo que no se le liberó vuelve a vos.",
};

export const viewport: Viewport = {
  themeColor: "#1b2f8f",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" className={`${bricolage.variable} ${openSans.variable} antialiased`}>
      <body className="flex min-h-screen flex-col bg-surface font-body-md text-body-md text-on-surface">
        <BilleteraProvider>{children}</BilleteraProvider>
      </body>
    </html>
  );
}
