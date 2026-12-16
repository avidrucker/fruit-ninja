const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3050;

// Serve static files
app.use(express.static(__dirname));

// Serve index.html for all routes
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// Loopback only, so nothing else on your network can reach this server.
app.listen(PORT, "127.0.0.1", () => {
  console.log(`🎮 Fruit Ninja Frontend running on http://localhost:${PORT}`);
});
