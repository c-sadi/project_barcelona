import type { Metadata } from "next";
import localFont from "next/font/local";
import { StoreProvider } from "@/lib/store";
import { AuthGate } from "@/components/AuthGate";
import { Toasts } from "@/components/Toasts";
import { UploadProvider } from "@/components/UploadModal";
import "./globals.css";

// Montserrat (licence OFL, app/fonts/Montserrat-OFL.txt) livrée avec le site : la construction
// ne dépend plus du téléchargement chez Google Fonts. Police variable : graisses 400 à 800.
const montserrat = localFont({
  src: "./fonts/montserrat-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-montserrat",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Oncue. — Relecture de sous-titres",
  description: "Oncue. : relecture, correction et validation des vidéos sous-titrées.",
  applicationName: "Oncue.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={montserrat.variable}>
      <body className="font-sans">
        <StoreProvider>
          <AuthGate>
            <UploadProvider>{children}</UploadProvider>
          </AuthGate>
          <Toasts />
        </StoreProvider>
      </body>
    </html>
  );
}
