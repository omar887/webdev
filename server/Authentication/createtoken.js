require("dotenv").config()
const jwt = require("jsonwebtoken")
function createaccesstoken(id,admin){
    const data ={
        id :id,
        isadmin:admin
    }
    const token = jwt.sign(data,process.env.ACCESS_SECRET,{expiresIn:"15m",algorithm:"HS256"})
    return token
}
function createrefreshtoken(id,admin){
        const data ={
        id :id,
        isadmin:admin
    }
        const token = jwt.sign(data,process.env.REFRESH_SECRET,{expiresIn:"7d",algorithm:"HS256"})
    return token


}
module.exports= {createaccesstoken,createrefreshtoken}