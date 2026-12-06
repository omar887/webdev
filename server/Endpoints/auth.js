const express = require("express")
const bcrypt = require("bcrypt")
const jwt = require("jsonwebtoken")
const verifytoken = require("../Authentication/authenticate")
const {injecttoken,cleartoken,hash}  = require("../Authentication/inject")
const users = require("../db/users.db")
const refreshTokens = require("../db/refreshTokens.db")
const {publicu} = require("../Authentication/user")

const router = express.Router()

const usernameregex = /^[A-Za-z0-9_]{3,20}$/
const emailregex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

router.post("/register", async (req, res) => {
    if (!req.body) {
        return res.status(400).json({ error: "invalid input" })
    }
    const {username,email,password }=req.body
    if (typeof username !=="string"||!usernameregex.test(username)) {
        return res.status(400).json({error:"invalid input"})
    }
    if (typeof email !=="string"||!emailregex.test(email)) {
        return res.status(400).json({error:"invalid input"})
    }
    if (typeof password !=="string"||password.length < 8||password.length > 72) {
        return res.status(400).json({ error:"invalid input"})
    }
    const password_has =await bcrypt.hash(password, 12)
    const user =await users.createUser(username, email, password_has)
    await injecttoken(res, user)
    res.status(201).json({ user:publicu(user) })
})
router.post("/login", async (req, res) => {
    if (!req.body) {
        return res.status(400).json({ error: "invalid input" })
    }
    const { email,password} =req.body
    if (typeof email !== "string"||typeof password !== "string") {
        return res.status(400).json({error: "invalid input" })
    }
    const user =await users.findUserByEmail(email)
    if (!user) {
        return res.status(401).json({error:"wrong email or password"})
    }
    const result = await bcrypt.compare(password, user.password_hash)
    if (!result) {
        return res.status(401).json({error: "wrong email or password" })
    }
    await injecttoken(res, user)
    res.json({ user: publicu(user) })
})
router.post("/refresh", async (req, res) => {
    const oldtoken = req.cookies.refreshtoken
    if (!oldtoken) {
        return res.status(401).json({ error: "no refresh token" })
    }
    let data
    try {
      data = jwt.verify(oldtoken, process.env.REFRESH_SECRET, { algorithms: ["HS256"] })
    } catch (err) {
        cleartoken(res)
        return res.status(401).json({ error: "notgood" })
    }
    const r = await refreshTokens.findRefreshToken(hash(oldtoken))
    if (!r) {
        cleartoken(res)
        return res.status(401).json({ error: "used" })
    }

    await refreshTokens.deleteRefreshToken(hash(oldtoken))
    const user = await users.findUserById(data.id)

    await injecttoken(res, user)
    res.json({ result: true })
})
router.post("/logout", async (req, res) => {
    const token = req.cookies.refreshtoken
    if (token) {
        await refreshTokens.deleteRefreshToken(hash(token))
    }
    cleartoken(res)
    res.json({ result: true })
})
router.get("/me", verifytoken, async (req, res) => {
    const user = await users.findUserById(req.user.id)
    if (!user) {
        return res.status(401).json({ error: "not good" })
    }
    res.json({ user: publicu(user) })
})
module.exports = router