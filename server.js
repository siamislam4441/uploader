const express = require("express");
const multer = require("multer");
const path = require("path");

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10 MB
});

const PORT = process.env.PORT || 3000;

const {
  GITHUB_TOKEN,
  TARGET_OWNER = "siamislam4441",
  TARGET_REPO,
  TARGET_BRANCH = "main",
  TARGET_PATH = "index.html",
  ADMIN_PASSCODE
} = process.env;

app.use(express.static(path.join(__dirname, "public")));

app.post("/api/replace-index", upload.single("indexFile"), async (req, res) => {
  try {
    if (!GITHUB_TOKEN || !TARGET_REPO || !ADMIN_PASSCODE) {
      return res.status(500).json({
        error: "Server env vars missing (GITHUB_TOKEN, TARGET_REPO, ADMIN_PASSCODE)."
      });
    }

    const passcode = req.body.passcode || req.headers["x-admin-passcode"];
    if (passcode !== ADMIN_PASSCODE) {
      return res.status(401).json({ error: "Invalid passcode." });
    }

    if (!req.file) {
      return res.status(400).json({ error: "Please upload an index.html file." });
    }

    const isHtml =
      req.file.originalname.toLowerCase().endsWith(".html") ||
      req.file.mimetype === "text/html";
    if (!isHtml) {
      return res.status(400).json({ error: "Only .html files are allowed." });
    }

    const apiBase = `https://api.github.com/repos/${TARGET_OWNER}/${TARGET_REPO}/contents/${encodeURIComponent(TARGET_PATH)}`;
    const headers = {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    // 1. Get current file SHA (if it already exists)
    let currentSha = null;
    const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(TARGET_BRANCH)}`, { headers });
    if (getRes.ok) {
      const existing = await getRes.json();
      currentSha = existing.sha;
    } else if (getRes.status !== 404) {
      const errText = await getRes.text();
      return res.status(getRes.status).json({ error: `GitHub read failed: ${errText}` });
    }

    // 2. Replace / create file via GitHub Contents API
    const commitMessage =
      (req.body.commitMessage && req.body.commitMessage.trim()) ||
      `Replace ${TARGET_PATH} via uploader web`;

    const body = {
      message: commitMessage,
      content: req.file.buffer.toString("base64"),
      branch: TARGET_BRANCH
    };
    if (currentSha) body.sha = currentSha;

    const putRes = await fetch(apiBase, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    const putData = await putRes.json();
    if (!putRes.ok) {
      return res.status(putRes.status).json({
        error: putData.message || "GitHub update failed."
      });
    }

    return res.json({
      ok: true,
      message: `${TARGET_PATH} replaced successfully.`,
      commitSha: putData.commit?.sha,
      htmlUrl: putData.content?.html_url
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Unexpected server error." });
  }
});

app.listen(PORT, () => {
  console.log(`Index updater running on port ${PORT}`);
});
