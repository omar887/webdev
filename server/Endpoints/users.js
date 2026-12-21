const express = require("express")
const verifytoken = require("../Authentication/authenticate")
const { publicu } = require("../Authentication/user")
const users = require("../Database_scripts/user")
const isimageurl = require("./imageurl")

const router = express.Router()

const usernameregex = /^[A-Za-z0-9_]{3,20}$/

router.patch("/me/username", verifytoken, async (req, res) => {
    if (!req.body) {
        return res.status(400).json({ error: "invalid input" })
    }
    const { username } = req.body
    if (typeof username !== "string" || !usernameregex.test(username)) {
        return res.status(400).json({ error: "invalid input" })
    }
    try {
        const user = await users.updateusername(req.user.id, username)
        res.json({ user: publicu(user) })
    } catch (err) {
        if (err.code === "23505") {
            return res.status(400).json({ error: "username taken" })
        }
        throw err
    }
})
router.patch("/me/avatar", verifytoken, async (req, res) => {
    if (!req.body) {
        return res.status(400).json({ error: "invalid input" })
    }
    const { avatarUrl } = req.body
    if (typeof avatarUrl !== "string" || (avatarUrl && !isimageurl(avatarUrl))) {
        return res.status(400).json({ error: "invalid input" })
    }
    const user = await users.updateavatar(req.user.id, avatarUrl)
    res.json({ user: publicu(user) })
})

router.patch("/me/banner", verifytoken, async (req, res) => {
    if (!req.body) {
        return res.status(400).json({ error: "invalid input" })
    }
    const { bannerUrl } = req.body
    if (typeof bannerUrl !== "string" || (bannerUrl && !isimageurl(bannerUrl))) {
        return res.status(400).json({ error: "invalid input" })
    }
    const user = await users.updatebanner(req.user.id, bannerUrl)
    res.json({ user: publicu(user) })
})

router.get("/me/communities", verifytoken, async (req, res) => {
    const communities = await users.getjoinedcommunities(req.user.id)
    res.json({ communities })
})

router.get("/:username", async (req, res) => {
    const user = await users.finduserbyusername(req.params.username)
    if (!user) {
        return res.status(404).json({ error: "user not found" })
    }
    res.json({ user: publicu(user) })
})

router.get("/:username/posts", async (req, res) => {
    const user = await users.finduserbyusername(req.params.username)
    if (!user) {
        return res.status(404).json({ error: "user not found" })
    }
    const posts = await users.getpostsbyauthor(user.id)
    res.json({ posts })
})

router.get("/:username/comments", async (req, res) => {
    const user = await users.finduserbyusername(req.params.username)
    if (!user) {
        return res.status(404).json({ error: "user not found" })
    }
    const comments = await users.getcommentsbyauthor(user.id)
    res.json({ comments })
})

module.exports = router