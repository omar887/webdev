const express = require("express");
const verifytoken = require("../Authentication/authenticate");
const chat = require("../Database_scripts/chat_scripts");
const users = require("../Database_scripts/user");
const { getIO } = require("../Socket/socket");
const { publish } = require("../Kafka/producer");
const { MESSAGE_SENT } = require("../Kafka/topics");

const router = express.Router();

const idRegex = /^[1-9]\d*$/;

// start or open a chat with someone (by username or user id)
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

    const result = await chat.findConversation(req.user.id, otherId);
    if (result.error === "self") {
      return res.status(400).json({ error: "Cannot message yourself" });
    }
    if (result.error === "not_found") {
      return res.status(404).json({ error: "User not found" });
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

// messages with one user (:id is the other user's id), ?beforeId=<id> loads older ones
router.get("/:id/messages", verifytoken, async (req, res) => {
  try {
    const peerId = req.params.id;
    if (!idRegex.test(peerId)) {
      return res.status(400).json({ error: "Invalid user id" });
    }

    let limit = parseInt(req.query.limit);
    if (!limit || limit < 1) {
      limit = 50;
    }
    if (limit > 100) {
      limit = 100;
    }

    let beforeId = null;
    if (req.query.beforeId) {
      if (!idRegex.test(String(req.query.beforeId))) {
        return res.status(400).json({ error: "Invalid beforeId" });
      }
      beforeId = req.query.beforeId;
    }

    const data = await chat.getMessages(req.user.id, peerId, limit, beforeId);
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// send a message to user :id
router.post("/:id/messages", verifytoken, async (req, res) => {
  try {
    const peerId = req.params.id;
    if (!idRegex.test(peerId)) {
      return res.status(400).json({ error: "Invalid user id" });
    }

    let body = "";
    if (req.body && typeof req.body.body === "string") {
      body = req.body.body.trim();
    }
    if (body.length === 0 || body.length > 4000) {
      return res.status(400).json({ error: "Message must be 1 to 4000 characters" });
    }

    const result = await chat.createMessage(req.user.id, peerId, body);
    if (result.error === "self") {
      return res.status(400).json({ error: "Cannot message yourself" });
    }
    if (result.error === "not_found") {
      return res.status(404).json({ error: "User not found" });
    }

    // push the saved message to both users
    const io = getIO();
    if (io) {
      io.to("user:" + result.senderId).emit("new_message", result.message);
      io.to("user:" + result.receiverId).emit("new_message", result.message);
    }

    res.status(201).json({ message: result.message });

    publish(MESSAGE_SENT, result.receiverId, {
      messageId: result.message.id,
      senderId: result.senderId,
      receiverId: result.receiverId,
    }).catch((err) => console.error("Kafka publish failed:", err.message));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// mark messages from user :id as read
router.post("/:id/read", verifytoken, async (req, res) => {
  try {
    const peerId = req.params.id;
    if (!idRegex.test(peerId)) {
      return res.status(400).json({ error: "Invalid user id" });
    }

    await chat.markAsRead(req.user.id, peerId);

    // clear the unread dot in my other open tabs
    const io = getIO();
    if (io) {
      io.to("user:" + req.user.id).emit("conversation_read", { peerId: String(peerId) });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;