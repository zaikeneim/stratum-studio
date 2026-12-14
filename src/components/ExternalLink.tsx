import { openUrl } from "@tauri-apps/plugin-opener";

/** Opens http(s) links in the system browser; the webview never navigates away. */
export function ExternalLink({ href, children, className }: { href?: string; children: React.ReactNode; className?: string }) {
  const external = !!href && /^https?:\/\//i.test(href);
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        if (external) void openUrl(href);
      }}
    >
      {children}
    </a>
  );
}
