import { ImageResponse } from "next/og"
import { Logo } from "@/lib/logo"
import { logoColor, siteDescription, siteName } from "@/lib/site"

export const alt = `Logo ${siteName}`
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

// Picture shown by social networks and chat apps when a link is shared
export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#fff" }}>
      <Logo size={240} color={logoColor} />
      <div style={{ fontSize: 110, color: "#0f172a", marginTop: 24 }}>{siteName}</div>
      <div style={{ fontSize: 36, color: "#475569", marginTop: 16, maxWidth: 900, textAlign: "center" }}>{siteDescription}</div>
    </div>,
    size,
  )
}
