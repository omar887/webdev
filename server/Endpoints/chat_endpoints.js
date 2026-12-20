const express = require("express");
const verifytoken = require("../Authentication/authenticate");
const chat = require("../Database_scripts/chat_scripts");
const users = require("../Database_scripts/user");
const { getIO } = require("../Socket/socket");

const router = express.Router();

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idRegex = /^[1-9]\d*$/;

// start a chat with someone (by username or by user id)
router.post("/", verifytoken, async (req, res) => {
  try {
    if (!req.body) {
      return res.status(400).json({ error: "username or participantId is required" });
    }

    let otherId = null;
    if (req.body.participantId) {
      otherId = req.body.participantId;
    } else if (typeof req.body.username === "string") {
      const target = await users.finduserbyusername(req.body.username.trim());
      if (!target) {
        return res.status(404).json({ error: "User not found" });
      }
      otherId = target.id;
    }

    if (!otherId || !idRegex.test(String(otherId))) {
      return res.status(400).json({ error: "username or participantId is required" });
    }

    const result = await chat.findOrCreateConversation(req.user.id, otherId);
    if (result.error === "self") {
      return res.status(400).json({ error: "Cannot message yourself" });
    }
    if (result.error === "not_found") {
      return res.status(404).json({ error: "User not found" });
    }

    // tell both users about the new chat so it shows in their list right away
    if (result.created) {
      const io = getIO();
      if (io) {
        io.to("user:" + result.user1Id).emit("new_conversation", result.chatForUser1);
        io.to("user:" + result.user2Id).emit("new_conversation", result.chatForUser2);
      }
      return res.status(201).json({ conversation: result.conversation });
    }

    res.json({ conversation: result.conversation });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// list my chats
router.get("/", verifytoken, async (req, res) => {
  try {
    const conversations = await chat.getConversations(req.user.id);
    res.json({ conversations: conversations });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// messages of one chat, ?before=<date> loads older ones
router.get("/:id/messages", verifytoken, async (req, res) => {
  try {
    const convId = req.params.id;
    if (!uuidRegex.test(convId)) {
      return res.status(400).json({ error: "Invalid conversation id" });
    }

    let limit = parseInt(req.query.limit);
    if (!limit || limit < 1) {
      limit = 50;
    }
    if (limit > 100) {
      limit = 100;
    }

    let before = null;
    if (req.query.before) {
      if (isNaN(Date.parse(req.query.before))) {
        return res.status(400).json({ error: "Invalid before date" });
      }
      before = req.query.before;
    }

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

// send a message
router.post("/:id/messages", verifytoken, async (req, res) => {
  try {
    const convId = req.params.id;
    if (!uuidRegex.test(convId)) {
      return res.status(400).json({ error: "Invalid conversation id" });
    }

    let body = "";
    if (req.body && typeof req.body.body === "string") {
      body = req.body.body.trim();
    }
    if (body.length === 0 || body.length > 4000) {
      return res.status(400).json({ error: "Message must be 1 to 4000 characters" });
    }

    const result = await chat.createMessage(convId, req.user.id, body);
    if (!result) {
      return res.status(403).json({ error: "Not part of this conversation" });
    }

    // the message is saved, now push it to both users
    const io = getIO();
    if (io) {
      io.to("user:" + result.user1Id).emit("new_message", result.message);
      io.to("user:" + result.user2Id).emit("new_message", result.message);
    }

    res.status(201).json({ message: result.message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// mark a chat as read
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

    // clear the unread dot in my other open tabs
    const io = getIO();
    if (io) {
      io.to("user:" + req.user.id).emit("conversation_read", { conversationId: convId });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
