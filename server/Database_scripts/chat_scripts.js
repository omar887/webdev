const pool = require("./pool");

function orderUsers(idA, idB) {
  const a = BigInt(idA);
  const b = BigInt(idB);
  if (a === b) return null;
  return a < b ? [a.toString(), b.toString()] : [b.toString(), a.toString()];
}

async function findOrCreateConversation(myId, otherId) {
  const pair = orderUsers(myId, otherId);
  if (!pair) return { error: "self" };
  const [user1, user2] = pair;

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

    let created = false;
    let convRes = await client.query(
      `INSERT INTO conversations (user1_id, user2_id)
       VALUES ($1, $2)
       ON CONFLICT (user1_id, user2_id) DO NOTHING
       RETURNING *`,
      [user1, user2]
    );

    let conv = convRes.rows[0];
    if (conv) {
      created = true;
    } else {
      const existing = await client.query(
        "SELECT * FROM conversations WHERE user1_id = $1 AND user2_id = $2",
        [user1, user2]
      );
      conv = existing.rows[0];
    }

    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id, last_read_at)
       VALUES ($1, $2, $4), ($1, $3, $4)
       ON CONFLICT (conversation_id, user_id) DO NOTHING`,
      [conv.id, user1, user2, conv.last_message_at]
    );

    await client.query("COMMIT");

    const u1 = usersRes.rows.find((u) => String(u.id) === user1);
    const u2 = usersRes.rows.find((u) => String(u.id) === user2);

    const makeView = (peer) => ({
      id: conv.id,
      createdAt: conv.created_at,
      lastMessageAt: conv.last_message_at,
      hasUnread: false,
      lastMessage: null,
      peer: {
        id: String(peer.id),
        username: peer.username,
        avatarUrl: peer.avatar_url || null,
      },
    });

    const forUser1 = makeView(u2);
    const forUser2 = makeView(u1);

    return {
      created,
      user1Id: user1,
      user2Id: user2,
      forUser1,
      forUser2,
      conversation: String(myId) === user1 ? forUser1 : forUser2,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function getConversations(userId) {
  const res = await pool.query(
    `SELECT
       c.id,
       c.created_at,
       c.last_message_at,
       (c.last_message_at > cm.last_read_at) AS has_unread,
       u.id AS peer_id,
       u.username AS peer_username,
       u.avatar_url AS peer_avatar_url,
       m.id AS last_msg_id,
       m.sender_id AS last_msg_sender,
       m.body AS last_msg_body,
       m.created_at AS last_msg_time
     FROM conversation_members cm
     JOIN conversations c ON c.id = cm.conversation_id
     JOIN users u ON u.id = CASE
       WHEN c.user1_id = $1 THEN c.user2_id
       ELSE c.user1_id
     END
     LEFT JOIN LATERAL (
       SELECT id, sender_id, body, created_at
       FROM messages
       WHERE conversation_id = c.id
       ORDER BY created_at DESC
       LIMIT 1
     ) m ON true
     WHERE cm.user_id = $1
     ORDER BY c.last_message_at DESC`,
    [userId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    lastMessageAt: r.last_message_at,
    hasUnread: Boolean(r.has_unread),
    peer: {
      id: String(r.peer_id),
      username: r.peer_username,
      avatarUrl: r.peer_avatar_url || null,
    },
    lastMessage: r.last_msg_id
      ? {
          id: r.last_msg_id,
          senderId: String(r.last_msg_sender),
          body: r.last_msg_body,
          createdAt: r.last_msg_time,
        }
      : null,
  }));
}

async function getMessages(conversationId, userId, limit = 50, before = null) {
  const member = await pool.query(
    "SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2",
    [conversationId, userId]
  );
  if (member.rowCount === 0) {
    return null;
  }

  const res = await pool.query(
    `SELECT id, conversation_id, sender_id, body, created_at
     FROM messages
     WHERE conversation_id = $1
       AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz)
     ORDER BY created_at DESC
     LIMIT $3`,
    [conversationId, before, limit + 1]
  );

  const hasMore = res.rows.length > limit;
  const rows = hasMore ? res.rows.slice(0, limit) : res.rows;

  const messages = rows.reverse().map((m) => ({
    id: m.id,
    conversationId: m.conversation_id,
    senderId: String(m.sender_id),
    body: m.body,
    createdAt: m.created_at,
  }));

  return { messages, hasMore };
}

async function createMessage(conversationId, senderId, body) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const convRes = await client.query(
      `SELECT c.user1_id, c.user2_id
       FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id
       WHERE c.id = $1 AND cm.user_id = $2
       FOR UPDATE OF c`,
      [conversationId, senderId]
    );

    const conv = convRes.rows[0];
    if (!conv) {
      await client.query("ROLLBACK");
      return null;
    }

    const msgRes = await client.query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, conversation_id, sender_id, body, created_at`,
      [conversationId, senderId, body]
    );
    const row = msgRes.rows[0];

    await client.query(
      "UPDATE conversations SET last_message_at = $2 WHERE id = $1",
      [conversationId, row.created_at]
    );

    await client.query(
      "UPDATE conversation_members SET last_read_at = $3 WHERE conversation_id = $1 AND user_id = $2",
      [conversationId, senderId, row.created_at]
    );

    await client.query("COMMIT");

    return {
      user1Id: String(conv.user1_id),
      user2Id: String(conv.user2_id),
      message: {
        id: row.id,
        conversationId: row.conversation_id,
        senderId: String(row.sender_id),
        body: row.body,
        createdAt: row.created_at,
      },
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function markAsRead(conversationId, userId) {
  const res = await pool.query(
    `UPDATE conversation_members
     SET last_read_at = NOW()
     WHERE conversation_id = $1 AND user_id = $2
     RETURNING last_read_at`,
    [conversationId, userId]
  );
  return res.rows[0] || null;
}

module.exports = {
  findOrCreateConversation,
  getConversations,
  getMessages,
  createMessage,
  markAsRead,
};