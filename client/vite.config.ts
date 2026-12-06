import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { hostname } from "node:os";

const deviceName = hostname().toLowerCase();

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    port: 3000,
    host: "0.0.0.0",
    // Support the hosting computer's name and the church's existing LAN alias.
    allowedHosts: [deviceName, `${deviceName}.local`, "leaveserver", "leaveserver.local"],
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4000",
        changeOrigin: true
      }
    }
  }
});
