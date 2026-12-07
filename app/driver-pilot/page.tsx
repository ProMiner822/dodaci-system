import { notFound } from "next/navigation";
import { DRIVER_PILOT, driverPilotEnabled } from "@/lib/driver-pilot";
import DriverPilotForm from "./pilot-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tropic · Test PDF pre rozvoz" };

export default function Page() {
  if (!driverPilotEnabled()) notFound();
  return <DriverPilotForm venue={DRIVER_PILOT.company} address={DRIVER_PILOT.address}
    ordered={DRIVER_PILOT.ordered} recipient={DRIVER_PILOT.recipient} />;
}
