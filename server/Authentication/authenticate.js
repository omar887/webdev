require("dotenv").config()
const jwt = require("jsonwebtoken")

function verifytoken(req, res, next) {
    const accesstoken = req.cookies && req.cookies.accesstoken
    try {
        const results = jwt.verify(accesstoken, process.env.ACCESS_SECRET)
        req.user = { id: results.id, isadmin: results.isadmin }
        next()
    } catch (err) {
        if (err.name == "TokenExpiredError") {
            return res.status(401).json({ error: "expired" })
        }
        return res.status(401).json({ error: "not good" })
    }
}

function optionaltoken(req, res, next) {
    const accesstoken = req.cookies && req.cookies.accesstoken
    if (!accesstoken) {
        req.user = null
        return next()
    }
    try {
        const results = jwt.verify(accesstoken, process.env.ACCESS_SECRET)
        req.user = { id: results.id, isadmin: results.isadmin }
    } catch (err) {
        if (err.name == "TokenExpiredError") {
            return res.status(401).json({ error: "expired" })
        }
        req.user = null
    }
    next()
}

verifytoken.optional = optionaltoken
module.exports = verifytoken
