import Image from "next/image";

export default function TropikLogo({ className }: { className?: string }) {
  return (
    <Image
      src="/icons/tropik-wordmark.svg"
      alt="TROPIK"
      width={550}
      height={170}
      unoptimized
      className={className}
    />
  );
}
