const pool = require("./pool");

function formatMessage(row) {
  return {
    id: String(row.message_id),
    senderId: String(row.sender_id),
    receiverId: String(row.receiver_id),
    body: row.message,
    createdAt: row.created_at,
  };
}

// find a user to start chatting with
async function findConversation(myId, otherId) {
  if (String(myId) === String(otherId)) {
    return { error: "self" };
  }

  const res = await pool.query(
    "SELECT id, username, avatar_url FROM users WHERE id = $1",
    [otherId]
  );
  if (res.rows.length === 0) {
    return { error: "not_found" };
  }

  const peer = res.rows[0];
  return {
    conversation: {
      id: String(peer.id),
      peerId: String(peer.id),
      peerUsername: peer.username,
      peerAvatar: peer.avatar_url,
      lastMessage: null,
      lastMessageAt: null,
      hasUnread: false,
    },
  };
}

// get all chats for one user, newest message first
async function getConversations(userId) {
  const res = await pool.query(
    `SELECT
       m.message_id,
       m.sender_id,
       m.receiver_id,
       m.message,
       m.created_at,
       m.is_read,
       u.username AS peer_username,
       u.avatar_url AS peer_avatar
     FROM chats_with m
     JOIN users u ON u.id = (CASE WHEN m.sender_id = $1 THEN m.receiver_id ELSE m.sender_id END)
     WHERE m.sender_id = $1 OR m.receiver_id = $1
     ORDER BY m.message_id DESC`,
    [userId]
  );

  const chats = [];
  const byPeer = {};

  for (let i = 0; i < res.rows.length; i++) {
    const r = res.rows[i];
    let peerId = String(r.sender_id);
    if (String(r.sender_id) === String(userId)) {
      peerId = String(r.receiver_id);
    }

    const isUnreadForMe = String(r.receiver_id) === String(userId) && !r.is_read;

    if (!byPeer[peerId]) {
      const chat = {
        id: peerId,
        peerId: peerId,
        peerUsername: r.peer_username,
        peerAvatar: r.peer_avatar,
        lastMessage: r.message,
        lastMessageAt: r.created_at,
        hasUnread: isUnreadForMe,
      };
      byPeer[peerId] = chat;
      chats.push(chat);
    } else if (isUnreadForMe) {
      byPeer[peerId].hasUnread = true;
    }
  }

  return chats;
}

// get messages between two users, optionally older than beforeId
async function getMessages(myId, peerId, limit, beforeId) {
  let res;
  if (beforeId) {
    res = await pool.query(
      `SELECT message_id, sender_id, receiver_id, message, created_at
       FROM chats_with
       WHERE ((sender_id = $1 AND receiver_id = $2)
           OR (sender_id = $2 AND receiver_id = $1))
         AND message_id < $3
       ORDER BY message_id DESC
       LIMIT $4`,
      [myId, peerId, beforeId, limit + 1]
    );
  } else {
    res = await pool.query(
      `SELECT message_id, sender_id, receiver_id, message, created_at
       FROM chats_with
       WHERE (sender_id = $1 AND receiver_id = $2)
          OR (sender_id = $2 AND receiver_id = $1)
       ORDER BY message_id DESC
       LIMIT $3`,
      [myId, peerId, limit + 1]
    );
  }

  let count = res.rows.length;
  let hasMore = false;
  if (count > limit) {
    hasMore = true;
    count = limit;
  }

  // reverse so oldest message is on top and newest is at the bottom
  const messages = [];
  for (let i = count - 1; i >= 0; i--) {
    messages.push(formatMessage(res.rows[i]));
  }

  return { messages: messages, hasMore: hasMore };
}

async function createMessage(senderId, receiverId, body) {
  if (String(senderId) === String(receiverId)) {
    return { error: "self" };
  }

  const userCheck = await pool.query("SELECT id FROM users WHERE id = $1", [receiverId]);
  if (userCheck.rows.length === 0) {
    return { error: "not_found" };
  }

  const res = await pool.query(
    `INSERT INTO chats_with (sender_id, receiver_id, message)
     VALUES ($1, $2, $3)
     RETURNING message_id, sender_id, receiver_id, message, created_at`,
    [senderId, receiverId, body]
  );

  // replying means I read their previous messages
  await pool.query(
    "UPDATE chats_with SET is_read = true WHERE sender_id = $1 AND receiver_id = $2 AND is_read = false",
    [receiverId, senderId]
  );

  const row = res.rows[0];
  return {
    senderId: String(row.sender_id),
    receiverId: String(row.receiver_id),
    message: formatMessage(row),
  };
}

async function markAsRead(myId, peerId) {
  await pool.query(
    "UPDATE chats_with SET is_read = true WHERE sender_id = $1 AND receiver_id = $2 AND is_read = false",
    [peerId, myId]
  );
  return true;
}

module.exports = {
  findConversation,
  getConversations,
  getMessages,
  createMessage,
  markAsRead,
};