import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import { Providers } from "@/components/providers";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const jetMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dracara Growth OS",
  description: "Growth OS command center for dracara.dev — leads and opportunities",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${jetMono.variable} min-h-screen font-sans`}>
        <Providers>{children}</Providers>
        {/* At the bottom, where a message covers neither the search nor the bell. */}
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: "!rounded-xl !border-border/70 !bg-card !text-foreground !shadow-lg",
              description: "!text-muted-foreground",
              actionButton: "!rounded-full !bg-foreground !px-3 !text-background",
              success: "[&_[data-icon]]:!text-emerald-600",
              error: "[&_[data-icon]]:!text-destructive",
              warning: "[&_[data-icon]]:!text-amber-500",
            },
          }}
        />
      </body>
    </html>
  );
}
