import { useEffect, useRef, useState } from "react";
import api from "./api/axios";
import { socket, connectSocket } from "./api/socket";
import "./Chat.css";

// add message only if it is not already in the list
function addIfNew(list, msg) {
    for (let i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(msg.id)) {
            return list;
        }
    }
    return list.concat(msg);
}

// prepend older messages without duplicates
function prependIfNew(older, current) {
    const ids = {};
    for (let i = 0; i < current.length; i++) {
        ids[String(current[i].id)] = true;
    }
    const fresh = [];
    for (let i = 0; i < older.length; i++) {
        if (!ids[String(older[i].id)]) {
            fresh.push(older[i]);
        }
    }
    return fresh.concat(current);
}

// update preview and move chat to the top of the sidebar
function updatePreview(list, peerId, msg, unread) {
    let found = null;
    const rest = [];
    for (let i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(peerId)) {
            found = {
                ...list[i],
                lastMessage: msg.body,
                lastMessageAt: msg.createdAt,
                hasUnread: unread,
            };
        } else {
            rest.push(list[i]);
        }
    }
    if (!found) {
        return null;
    }
    return [found].concat(rest);
}

export default function Chat() {
    const [me, setMe] = useState(null);
    const [loading, setLoading] = useState(true);
    const [conversations, setConversations] = useState([]);
    const [activeChat, setActiveChat] = useState(null);
    const [messages, setMessages] = useState([]);
    const [hasMore, setHasMore] = useState(false);
    const [usernameInput, setUsernameInput] = useState("");
    const [text, setText] = useState("");
    const [error, setError] = useState("");
    const [sending, setSending] = useState(false);

    const bottomRef = useRef(null);
    const chatsRef = useRef([]);
    const activeId = activeChat ? activeChat.id : null;

    useEffect(function () {
        chatsRef.current = conversations;
    }, [conversations]);

    async function loadConversations() {
        try {
            const res = await api.get("/conversations");
            setConversations(res.data.conversations);
        } catch (err) {
            console.error(err);
            setError("Failed to load chats");
        }
    }

    function markLocalRead(peerId) {
        setConversations(function (prev) {
            const next = [];
            for (let i = 0; i < prev.length; i++) {
                if (String(prev[i].id) === String(peerId)) {
                    next.push({ ...prev[i], hasUnread: false });
                } else {
                    next.push(prev[i]);
                }
            }
            return next;
        });
    }

    async function openConversation(chatObj) {
        setActiveChat(chatObj);
        setMessages([]);
        setHasMore(false);
        setError("");

        try {
            const res = await api.get("/conversations/" + chatObj.id + "/messages");
            setMessages(res.data.messages);
            setHasMore(res.data.hasMore);

            if (res.data.messages.length > 0) {
                await api.post("/conversations/" + chatObj.id + "/read");
                markLocalRead(chatObj.id);
            }
        } catch (err) {
            console.error(err);
            setError("Failed to load messages");
        }
    }

    // check if logged in, connect socket, and load inbox
    useEffect(function () {
        api
            .get("/auth/me")
            .then(function (res) {
                setMe(res.data.user);
                connectSocket();
                loadConversations();
            })
            .catch(function () {
                setMe(null);
            })
            .finally(function () {
                setLoading(false);
            });
    }, []);

    // listen to live socket events
    useEffect(
        function () {
            if (!me) {
                return;
            }

            function onConnect() {
                setError("");
                loadConversations();
                if (activeId) {
                    api
                        .get("/conversations/" + activeId + "/messages")
                        .then(function (res) {
                            setMessages(res.data.messages);
                            setHasMore(res.data.hasMore);
                        })
                        .catch(function () { });
                }
            }

            function onConnectError() {
                setError("Live connection lost. Refresh the page.");
            }

            async function onNewMessage(msg) {
                let peerId = msg.senderId;
                const isMine = String(msg.senderId) === String(me.id);
                if (isMine) {
                    peerId = msg.receiverId;
                }

                const isOpen = activeId && String(peerId) === String(activeId);
                if (isOpen) {
                    setMessages(function (prev) {
                        return addIfNew(prev, msg);
                    });

                    if (!isMine) {
                        await api.post("/conversations/" + peerId + "/read").catch(function () { });
                    }
                }

                const updated = updatePreview(chatsRef.current, peerId, msg, !isOpen && !isMine);
                if (updated) {
                    setConversations(updated);
                } else {
                    loadConversations();
                }
            }

            function onConversationRead(data) {
                if (data && data.peerId) {
                    markLocalRead(data.peerId);
                } else {
                    loadConversations();
                }
            }

            socket.on("connect", onConnect);
            socket.on("connect_error", onConnectError);
            socket.on("new_message", onNewMessage);
            socket.on("conversation_read", onConversationRead);

            return function () {
                socket.off("connect", onConnect);
                socket.off("connect_error", onConnectError);
                socket.off("new_message", onNewMessage);
                socket.off("conversation_read", onConversationRead);
            };
        },
        [me, activeId]
    );

    // scroll to bottom when the last message changes
    let lastMsgId = null;
    if (messages.length > 0) {
        lastMsgId = messages[messages.length - 1].id;
    }

    useEffect(
        function () {
            if (bottomRef.current) {
                bottomRef.current.scrollIntoView({ behavior: "smooth" });
            }
        },
        [lastMsgId]
    );

    async function handleStartChat(e) {
        e.preventDefault();
        setError("");
        const name = usernameInput.trim();
        if (!name) {
            return;
        }

        try {
            const res = await api.post("/conversations", { username: name });
            const conv = res.data.conversation;
            setUsernameInput("");
            setConversations(function (prev) {
                for (let i = 0; i < prev.length; i++) {
                    if (String(prev[i].id) === String(conv.id)) {
                        return prev;
                    }
                }
                return [conv].concat(prev);
            });
            openConversation(conv);
        } catch (err) {
            if (err.response && err.response.data && err.response.data.error) {
                setError(err.response.data.error);
            } else {
                setError("Could not start chat");
            }
        }
    }

    async function handleLoadOlder() {
        if (!activeId || messages.length === 0) {
            return;
        }

        try {
            const res = await api.get("/conversations/" + activeId + "/messages", {
                params: { beforeId: messages[0].id },
            });
            setMessages(function (prev) {
                return prependIfNew(res.data.messages, prev);
            });
            setHasMore(res.data.hasMore);
        } catch (err) {
            console.error(err);
            setError("Failed to load older messages");
        }
    }

    async function handleSend(e) {
        e.preventDefault();
        setError("");
        const body = text.trim();
        if (!activeId || !body || sending) {
            return;
        }

        setSending(true);
        try {
            const res = await api.post("/conversations/" + activeId + "/messages", {
                body: body,
            });
            const saved = res.data.message;
            setText("");
            setMessages(function (prev) {
                return addIfNew(prev, saved);
            });
            const updated = updatePreview(chatsRef.current, activeId, saved, false);
            if (updated) {
                setConversations(updated);
            }
        } catch (err) {
            console.error(err);
            setError("Failed to send message");
        }
        setSending(false);
    }

    if (loading) {
        return <div className="chat-page">Loading chat...</div>;
    }
    if (!me) {
        return <div className="chat-page">Log in to use chat.</div>;
    }

    return (
        <div className="chat-page">
            <div className="chat-sidebar">
                <div className="chat-header">
                    <h3>Chats</h3>
                    <span className="chat-me">u/{me.username}</span>
                </div>

                <form className="chat-new" onSubmit={handleStartChat}>
                    <input
                        type="text"
                        placeholder="Start chat by username..."
                        value={usernameInput}
                        onChange={function (e) {
                            setUsernameInput(e.target.value);
                        }}
                    />
                    <button type="submit">Start</button>
                </form>

                <div className="chat-list">
                    {conversations.length === 0 && <p className="chat-empty">No chats yet</p>}
                    {conversations.map(function (c) {
                        let itemClass = "chat-item";
                        if (activeId && String(c.id) === String(activeId)) {
                            itemClass = "chat-item active";
                        }

                        return (
                            <button
                                key={c.id}
                                type="button"
                                className={itemClass}
                                onClick={function () {
                                    openConversation(c);
                                }}
                            >
                                <div className="chat-item-row">
                                    <span className="chat-peer">u/{c.peerUsername}</span>
                                    {c.hasUnread && <span className="chat-dot" />}
                                </div>
                                <div className="chat-preview">{c.lastMessage || "No messages yet"}</div>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="chat-main">
                {error && <div className="chat-error">{error}</div>}

                {!activeChat && <div className="chat-empty">Select a chat or start a new one</div>}

                {activeChat && (
                    <>
                        <div className="chat-header">
                            <strong>u/{activeChat.peerUsername}</strong>
                        </div>

                        <div className="chat-messages">
                            {hasMore && (
                                <button type="button" className="chat-load-more" onClick={handleLoadOlder}>
                                    Load older messages
                                </button>
                            )}

                            {messages.map(function (m) {
                                let msgClass = "chat-msg theirs";
                                if (String(m.senderId) === String(me.id)) {
                                    msgClass = "chat-msg mine";
                                }

                                const time = new Date(m.createdAt).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                });

                                return (
                                    <div key={m.id} className={msgClass}>
                                        <div>{m.body}</div>
                                        <span className="chat-time">{time}</span>
                                    </div>
                                );
                            })}
                            <div ref={bottomRef} />
                        </div>

                        <form className="chat-input-bar" onSubmit={handleSend}>
                            <input
                                type="text"
                                placeholder="Type a message..."
                                value={text}
                                maxLength={4000}
                                onChange={function (e) {
                                    setText(e.target.value);
                                }}
                            />
                            <button type="submit" disabled={sending || !text.trim()}>
                                {sending ? "Sending..." : "Send"}
                            </button>
                        </form>
                    </>
                )}
            </div>
        </div>
    );
}
