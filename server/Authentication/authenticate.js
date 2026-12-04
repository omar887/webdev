const jwt = require('jsonwebtoken')
function verifytoken(req,res,next){
    const accesstoken = req.cookies.accesstoken
    try{
    const results = jwt.verify(accesstoken,secretaccesskey)
    req.user = {id:results.userid,isadmin:results.isadmin}
    next()
    }
    catch(err){
        if(err.name=="TokenExpiredError")
        return res.status(401).json({error:"expired"})
        else return res.status(401).json({error:"not good"})
    }
    
}
module.exports = verifytoken