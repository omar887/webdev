const crypto = require("crypto")
const { createaccesstoken, createrefreshtoken } = require("./createtoken")
const { savedbrefresh } = require("../Database_scripts/refreshtoken")
function hash(token){
    return crypto.createHash("sha256").update(token).digest("hex")
}
function setAccessCookie(res,user) {
    const access = createaccesstoken(user.id,user.isadmin)
    res.cookie("accesstoken", access, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/",
        maxAge:7*24*60*60*1000
    })
}
async function injecttoken(res,user) {
    const refresh = createrefreshtoken(user.id,user.isadmin)
    await savedbrefresh(user.id,hash(refresh))
    setAccessCookie(res, user)
    res.clearCookie("refreshtoken", {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/"
    })
    res.cookie("refreshtoken", refresh, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/auth",
        maxAge:7*24*60*60*1000
    })


}
function cleartoken(res){
    res.clearCookie("accesstoken", {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/"
    })

    res.clearCookie("refreshtoken", {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/auth"
    })

    res.clearCookie("refreshtoken", {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/"
    })
}

module.exports = {injecttoken,setAccessCookie,cleartoken,hash}