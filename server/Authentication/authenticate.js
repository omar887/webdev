require("dotenv").config()
const jwt = require('jsonwebtoken')
function verifytoken(req,res,next){
    const accesstoken = req.cookies.accesstoken
    try{
    const results = jwt.verify(accesstoken,process.env.ACCESS_SECRET)
    req.user = {id:results.id,isadmin:results.isadmin}
    next()
    }
    catch(err){
        if(err.name=="TokenExpiredError")
        return res.status(401).json({error:"expired"})
        else return res.status(401).json({error:"not good"})
    }   
}
module.exports = verifytoken

