import type { SVGProps } from "react";

export type IconName =
  | "arrow"
  | "back"
  | "forward"
  | "reload"
  | "history"
  | "settings"
  | "close"
  | "star"
  | "trash"
  | "download"
  | "copy"
  | "external"
  | "check"
  | "plus";

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  const paths: Record<IconName, React.ReactNode> = {
    arrow: <><path d="M5 12h14"/><path d="m14 6 6 6-6 6"/></>,
    back: <><path d="M19 12H5"/><path d="m10 18-6-6 6-6"/></>,
    forward: <><path d="M5 12h14"/><path d="m14 6 6 6-6 6"/></>,
    reload: <><path d="M20 11a8 8 0 1 0-2.35 5.65"/><path d="M20 4v7h-7"/></>,
    history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></>,
    settings: <><path d="M4 7h16"/><path d="M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/></>,
    close: <><path d="m6 6 12 12"/><path d="M18 6 6 18"/></>,
    star: <path d="m12 3 2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 17.03l-5.5 2.89 1.05-6.12L3.1 9.47l6.15-.9L12 3Z"/>,
    trash: <><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="m6 7 1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></>,
    download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 19h16"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/></>,
    external: <><path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18 13v7H4V6h7"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    plus: <><path d="M12 5v14"/><path d="M5 12h14"/></>,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" {...props}>
      {paths[name]}
    </svg>
  );
}
