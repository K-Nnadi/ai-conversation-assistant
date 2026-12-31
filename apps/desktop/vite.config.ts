import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const networkDetails =
  process.env.NETWORK_DETAILS ?? process.env.VITE_NETWORK_DETAILS ?? "redacted";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  define: {
    "import.meta.env.VITE_NETWORK_DETAILS": JSON.stringify(networkDetails),
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
