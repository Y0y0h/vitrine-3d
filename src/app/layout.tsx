import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ma Vitrine STL & Images",
  description: "Catalogue privé de modèles 3D et images",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr">
      <body className="bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}