import type { Metadata } from "next";
import DriverPortal from "./portal";

export const metadata: Metadata = {
  title: "Vodiči | Tropic Rozvoz",
  robots: { index: false, follow: false },
  manifest: "/vodic/rozvoz.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Tropic Rozvoz" },
  icons: { apple: [{ url: "/icons/rozvoz-192.png", sizes: "192x192" }] },
};

export default function DriverPage(){return <DriverPortal />;}
