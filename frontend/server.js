import express from "express";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3050;

// Only what the browser needs: never package.json, node_modules or tests.
for (const page of ["index.html", "landing.html", "game.html", "health.html"]) {
  app.get(`/${page}`, (_req, res) => res.sendFile(join(here, page)));
}
app.use("/src", express.static(join(here, "src")));
app.use("/assets", express.static(join(here, "assets")));
app.get("*", (_req, res) => res.sendFile(join(here, "index.html")));

// Loopback only, so nothing else on your network can reach this server.
app.listen(PORT, "127.0.0.1", () => {
  console.log(`🎮 Fruit Ninja Frontend running on http://localhost:${PORT}`);
});
