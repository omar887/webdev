const pool = require("./pool");

// put the smaller id first so the same two users always map to the same row
function orderUsers(idA, idB) {
  const a = Number(idA);
  const b = Number(idB);
  if (a === b) {
    return null;
  }
  if (a < b) {
    return [a, b];
  }
  return [b, a];
}

function buildChat(conv, peer) {
  return {
    id: conv.id,
    peerId: String(peer.id),
    peerUsername: peer.username,
    peerAvatar: peer.avatar_url,
    lastMessage: null,
    lastMessageAt: conv.last_message_at,
    hasUnread: false,
  };
}

function formatMessage(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: String(row.sender_id),
    body: row.body,
    createdAt: row.created_at,
  };
}

async function findOrCreateConversation(myId, otherId) {
  const pair = orderUsers(myId, otherId);
  if (pair === null) {
    return { error: "self" };
  }
  const user1 = pair[0];
  const user2 = pair[1];

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const usersRes = await client.query(
      "SELECT id, username, avatar_url FROM users WHERE id = $1 OR id = $2",
      [user1, user2]
    );
    if (usersRes.rows.length < 2) {
      await client.query("ROLLBACK");
      return { error: "not_found" };
    }

    // if two requests run at the same time, only one insert wins
    let created = false;
    let conv;
    const insertRes = await client.query(
      `INSERT INTO conversations (user1_id, user2_id)
       VALUES ($1, $2)
       ON CONFLICT (user1_id, user2_id) DO NOTHING
       RETURNING *`,
      [user1, user2]
    );
    if (insertRes.rows.length > 0) {
      conv = insertRes.rows[0];
      created = true;
    } else {
      const existingRes = await client.query(
        "SELECT * FROM conversations WHERE user1_id = $1 AND user2_id = $2",
        [user1, user2]
      );
      conv = existingRes.rows[0];
    }

    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id, last_read_at)
       VALUES ($1, $2, $4), ($1, $3, $4)
       ON CONFLICT (conversation_id, user_id) DO NOTHING`,
      [conv.id, user1, user2, conv.last_message_at]
    );

    await client.query("COMMIT");

    let firstUser = null;
    let secondUser = null;
    for (let i = 0; i < usersRes.rows.length; i++) {
      const u = usersRes.rows[i];
      if (Number(u.id) === user1) {
        firstUser = u;
      } else {
        secondUser = u;
      }
    }

    const chatForUser1 = buildChat(conv, secondUser);
    const chatForUser2 = buildChat(conv, firstUser);

    let myChat = chatForUser2;
    if (Number(myId) === user1) {
      myChat = chatForUser1;
    }

    return {
      created: created,
      user1Id: user1,
      user2Id: user2,
      chatForUser1: chatForUser1,
      chatForUser2: chatForUser2,
      conversation: myChat,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function getConversations(userId) {
  const res = await pool.query(
    `SELECT
       c.id,
       c.last_message_at,
       c.last_message_at > cm.last_read_at AS has_unread,
       u.id AS peer_id,
       u.username AS peer_username,
       u.avatar_url AS peer_avatar,
       (SELECT body FROM messages
        WHERE conversation_id = c.id
        ORDER BY created_at DESC
        LIMIT 1) AS last_message
     FROM conversation_members cm
     JOIN conversations c ON c.id = cm.conversation_id
     JOIN users u ON u.id = (CASE WHEN c.user1_id = $1 THEN c.user2_id ELSE c.user1_id END)
     WHERE cm.user_id = $1
     ORDER BY c.last_message_at DESC`,
    [userId]
  );

  const chats = [];
  for (let i = 0; i < res.rows.length; i++) {
    const r = res.rows[i];
    chats.push({
      id: r.id,
      peerId: String(r.peer_id),
      peerUsername: r.peer_username,
      peerAvatar: r.peer_avatar,
      lastMessage: r.last_message,
      lastMessageAt: r.last_message_at,
      hasUnread: r.has_unread,
    });
  }
  return chats;
}

async function getMessages(conversationId, userId, limit, before) {
  const member = await pool.query(
    "SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2",
    [conversationId, userId]
  );
  if (member.rows.length === 0) {
    return null;
  }

  // ask for one extra row to know if there are older messages
  let res;
  if (before) {
    res = await pool.query(
      `SELECT id, conversation_id, sender_id, body, created_at
       FROM messages
       WHERE conversation_id = $1 AND created_at < $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [conversationId, before, limit + 1]
    );
  } else {
    res = await pool.query(
      `SELECT id, conversation_id, sender_id, body, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [conversationId, limit + 1]
    );
  }

  let count = res.rows.length;
  let hasMore = false;
  if (count > limit) {
    hasMore = true;
    count = limit;
  }

  // rows come newest first, the chat needs oldest first
  const messages = [];
  for (let i = count - 1; i >= 0; i--) {
    messages.push(formatMessage(res.rows[i]));
  }

  return { messages: messages, hasMore: hasMore };
}

async function createMessage(conversationId, senderId, body) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // lock the conversation so messages in the same chat are saved one at a time
    const convRes = await client.query(
      `SELECT c.user1_id, c.user2_id
       FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id
       WHERE c.id = $1 AND cm.user_id = $2
       FOR UPDATE OF c`,
      [conversationId, senderId]
    );
    if (convRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return null;
    }
    const conv = convRes.rows[0];

    // milliseconds only, so the time stays the same after going through javascript
    const msgRes = await client.query(
      `INSERT INTO messages (conversation_id, sender_id, body, created_at)
       VALUES ($1, $2, $3, date_trunc('milliseconds', clock_timestamp()))
       RETURNING id, conversation_id, sender_id, body, created_at`,
      [conversationId, senderId, body]
    );
    const row = msgRes.rows[0];

    await client.query(
      "UPDATE conversations SET last_message_at = GREATEST(last_message_at, $2) WHERE id = $1",
      [conversationId, row.created_at]
    );

    // the sender has obviously read their own message
    await client.query(
      `UPDATE conversation_members
       SET last_read_at = GREATEST(last_read_at, $3)
       WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, senderId, row.created_at]
    );

    await client.query("COMMIT");

    return {
      user1Id: String(conv.user1_id),
      user2Id: String(conv.user2_id),
      message: formatMessage(row),
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function markAsRead(conversationId, userId) {
  // read up to the newest saved message, never move backwards
  const res = await pool.query(
    `UPDATE conversation_members
     SET last_read_at = GREATEST(
       last_read_at,
       (SELECT last_message_at FROM conversations WHERE id = $1)
     )
     WHERE conversation_id = $1 AND user_id = $2
     RETURNING last_read_at`,
    [conversationId, userId]
  );
  if (res.rows.length === 0) {
    return null;
  }
  return res.rows[0];
}

module.exports = {
  findOrCreateConversation,
  getConversations,
  getMessages,
  createMessage,
  markAsRead,
};
