const express = require("express");
const verifytoken = require("../Authentication/authenticate");
const chat = require("../Database_scripts/chat_scripts");
const users = require("../Database_scripts/user");
const { getIO } = require("../Socket/socket");

const router = express.Router();
const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post("/", verifytoken, async (req, res) => {
  try {
    let otherId = req.body?.participantId;

    if (!otherId && typeof req.body?.username === "string") {
      const target = await users.finduserbyusername(req.body.username.trim());
      if (!target) {
        return res.status(404).json({ error: "User not found" });
      }
      otherId = target.id;
    }

    if (!otherId || !/^[1-9]\d*$/.test(String(otherId))) {
      return res.status(400).json({ error: "Valid username or participantId is required" });
    }

    const result = await chat.findOrCreateConversation(req.user.id, otherId);
    if (result.error === "self") {
      return res.status(400).json({ error: "Cannot message yourself" });
    }
    if (result.error === "not_found") {
      return res.status(404).json({ error: "User not found" });
    }

    if (result.created) {
      const io = getIO();
      if (io) {
        io.to(`user:${result.user1Id}`).emit("new_conversation", result.forUser1);
        io.to(`user:${result.user2Id}`).emit("new_conversation", result.forUser2);
      }
    }

    res.status(result.created ? 201 : 200).json({ conversation: result.conversation });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/", verifytoken, async (req, res) => {
  try {
    const conversations = await chat.getConversations(req.user.id);
    res.json({ conversations });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/:id/messages", verifytoken, async (req, res) => {
  try {
    const convId = req.params.id;
    if (!uuidRegex.test(convId)) {
      return res.status(400).json({ error: "Invalid conversation id" });
    }

    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const before = req.query.before || null;

    const data = await chat.getMessages(convId, req.user.id, limit, before);
    if (!data) {
      return res.status(403).json({ error: "Not part of this conversation" });
    }

    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/:id/messages", verifytoken, async (req, res) => {
  try {
    const convId = req.params.id;
    if (!uuidRegex.test(convId)) {
      return res.status(400).json({ error: "Invalid conversation id" });
    }

    const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
    if (!body || body.length > 4000) {
      return res.status(400).json({ error: "Message must be 1 to 4000 characters" });
    }

    const result = await chat.createMessage(convId, req.user.id, body);
    if (!result) {
      return res.status(403).json({ error: "Not part of this conversation" });
    }

    const io = getIO();
    if (io) {
      io.to(`user:${result.user1Id}`)
        .to(`user:${result.user2Id}`)
        .emit("new_message", result.message);
    }

    res.status(201).json({ message: result.message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/:id/read", verifytoken, async (req, res) => {
  try {
    const convId = req.params.id;
    if (!uuidRegex.test(convId)) {
      return res.status(400).json({ error: "Invalid conversation id" });
    }

    const updated = await chat.markAsRead(convId, req.user.id);
    if (!updated) {
      return res.status(403).json({ error: "Not part of this conversation" });
    }

    const io = getIO();
    if (io) {
      io.to(`user:${req.user.id}`).emit("conversation_read", {
        conversationId: convId,
      });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;