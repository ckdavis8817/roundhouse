import type { MetadataRoute } from "next";
import { brand } from "@/config/brand";

export default (): MetadataRoute.Manifest => ({
  name: brand.name, short_name: brand.name, description: brand.description, start_url: "/round", display: "standalone", background_color: "#EDF2EF", theme_color: "#0F1F1A",
  icons: [192, 512].map((s) => ({ src: `/icons/${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose: "any" })),
});
