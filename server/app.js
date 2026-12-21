require("dotenv").config()
const http = require("http")
const express = require("express")
const cookieParser = require("cookie-parser")
const cors = require("cors")
const { initSocket } = require("./Socket/socket")
const { startNotificationsConsumer } = require("./Kafka/consumers/notifications")
const { startEmbeddingsWorker } = require("./Queue/embeddings_worker")
const { rankerName } = require("./Database_scripts/search_scripts")

const app = express()
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173", credentials: true }))
app.use(express.json({ limit: "10mb" }))
app.use(cookieParser())

app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        search: {
            configured: Boolean(process.env.DATABASE_URL),
            ranker: rankerName(),
        },
    })
})

app.use("/api/ai", require("./Endpoints/ai_endpoints"))
app.use("/auth", require("./Endpoints/auth"))
app.use("/users", require("./Endpoints/users"))
app.use("/conversations", require("./Endpoints/chat_endpoints"))
app.use(require("./Endpoints/posts_endpoints"))
app.use(require("./Endpoints/votes_endpoints"))
app.use(require("./Endpoints/comment_endpoints"))
app.use(require("./Endpoints/Communities_Endpoints"))
app.use(require("./Endpoints/recommend"))
app.use(require("./Endpoints/search_endpoints"))
app.use(require("./Endpoints/notification_endpoints"))

// Teammate's /api mount from origin/frontend (same routers also served under /api).
const apiRouter = express.Router()
apiRouter.use("/auth", require("./Endpoints/auth"))
apiRouter.use("/users", require("./Endpoints/users"))
apiRouter.use("/conversations", require("./Endpoints/chat_endpoints"))
apiRouter.use(require("./Endpoints/posts_endpoints"))
apiRouter.use(require("./Endpoints/votes_endpoints"))
apiRouter.use(require("./Endpoints/comment_endpoints"))
apiRouter.use(require("./Endpoints/Communities_Endpoints"))
apiRouter.use(require("./Endpoints/recommend"))
app.use("/api", apiRouter)

process.on("unhandledRejection", (err) => {
    console.error(err)
})

const server = http.createServer(app)
initSocket(server)

if (require.main === module) {
    startNotificationsConsumer().catch((err) =>
        console.error("Notifications consumer failed to start:", err.message)
    )
    startEmbeddingsWorker().catch((err) =>
        console.error("Embeddings worker failed to start:", err.message)
    )
    server.listen(process.env.PORT || 3000)
}

module.exports = app
