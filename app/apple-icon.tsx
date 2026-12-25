import { ImageResponse } from "next/og"
import { Logo } from "@/lib/logo"
import { logoColor } from "@/lib/site"

export const size = { width: 180, height: 180 }
export const contentType = "image/png"

export default function AppleIcon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: logoColor }}>
      <Logo size={128} color="#fff" />
    </div>,
    size,
  )
}
