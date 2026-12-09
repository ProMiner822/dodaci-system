import type { Metadata } from "next";
import DriverPortal from "./portal";

export const metadata: Metadata = {
  title: "Vodiči | Tropic Rozvoz",
  robots: { index: false, follow: false },
  manifest: "/vodic/rozvoz.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Tropic Rozvoz" },
  icons: { apple: [{ url: "/icons/tropik-rozvoz-180.png", sizes: "180x180" }] },
};

export default function DriverPage(){return <DriverPortal />;}
