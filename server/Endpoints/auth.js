const express = require("express")
const bcrypt = require("bcrypt")
const jwt = require("jsonwebtoken")
const verifytoken = require("../Authentication/authenticate")
const {injecttoken,setAccessCookie,cleartoken,hash}  = require("../Authentication/inject")
const users = require("../Database_scripts/user")
const refreshtokens = require("../Database_scripts/refreshtoken")
const {publicu} = require("../Authentication/user")

const { OAuth2Client } = require("google-auth-library")

const googleclient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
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
    let user
    try{
    user =await users.createuser(username, email, password_has)}
    catch(err){
        if(err.code==="23505"){
            return res.status(400).json({error:"usernmae or email taken"})
        }
        throw err
    }
    await injecttoken(res, user)
    res.status(201).json({ user:publicu(user) })
})
router.post("/login", async (req, res) => {
    try {
        if (!req.body) {
            return res.status(400).json({ error: "invalid input" })
        }
        const { email, password } = req.body
        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ error: "invalid input" })
        }
        const user = await users.finduserbyemail(email)
        if (!user || !user.password_hash) {
            return res.status(401).json({ error: "wrong email or password" })
        }
        const result = await bcrypt.compare(password, user.password_hash)
        if (!result) {
            return res.status(401).json({ error: "wrong email or password" })
        }
        await injecttoken(res, user)
        res.json({ user: publicu(user) })
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: "Internal server error" })
    }
})
router.post("/google", async (req, res) => {
    const credential = req.body?.credential
    if (typeof credential !== "string") {
        return res.status(400).json({ error: "invalid input" })
    }
    let payload
    try {
        const ticket = await googleclient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID })
        payload = ticket.getPayload()
    } catch (err) {
        return res.status(401).json({ error: "bad google token" })
    }
    if (String(payload.email_verified) !== "true") {
        return res.status(401).json({ error: "google email not verified" })
    }
    let user = await users.finduserbyemail(payload.email)
    const isNew = !user
    if (!user) {
        const username = payload.email.split("@")[0].replace(/[^A-Za-z0-9_]/g, "").slice(0, 15) + Math.floor(Math.random() * 10000)
        const password_has = await bcrypt.hash(crypto.randomUUID(), 12)
        user = await users.createuser(username, payload.email, password_has)
    }
    await injecttoken(res, user)
    res.json({ user: publicu(user), isNew })
})
router.post("/refresh", async (req, res) => {
    try {
        const oldtoken = req.cookies && req.cookies.refreshtoken
        if (!oldtoken) {
            cleartoken(res)
            return res.status(401).json({ error: "no refresh token" })
        }
        let data
        try {
            data = jwt.verify(oldtoken, process.env.REFRESH_SECRET, { algorithms: ["HS256"] })
        } catch {
            cleartoken(res)
            return res.status(401).json({ error: "notgood" })
        }
        const r = await refreshtokens.findrefreshtoken(hash(oldtoken))
        if (!r) {
            cleartoken(res)
            return res.status(401).json({ error: "used" })
        }

        const user = await users.findmebyid(data.id)
        if (!user) {
            cleartoken(res)
            return res.status(401).json({ error: "not good" })
        }

        setAccessCookie(res, user)
        res.json({ result: true })
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: "Internal server error" })
    }
})
router.post("/logout", async (req, res) => {
    try {
        const token = req.cookies && req.cookies.refreshtoken
        if (token) {
            await refreshtokens.deleterefreshtoken(hash(token))
        }
    } catch (err) {
        console.error(err)
    }
    cleartoken(res)
    res.json({ result: true })
})
router.get("/me", verifytoken, async (req, res) => {
    const user = await users.findmebyid(req.user.id)
    if (!user) {
        return res.status(401).json({ error: "not good" })
    }
    res.json({ user: publicu(user) })
})
module.exports = router