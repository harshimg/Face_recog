import type { Metadata } from "next";
import "./globals.css";
import { AppProvider } from "@/components/AppContext";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "VISION // Multi-Face Recognition",
  description:
    "Real-time multi-face detection, recognition, enrollment, and audit logging workstation.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#000000] text-[#EDEDED] antialiased overflow-hidden h-screen flex flex-col">
        <AppProvider>
          <Header />
          <main className="flex-1 min-h-0 overflow-hidden">{children}</main>
        </AppProvider>
      </body>
    </html>
  );
}
