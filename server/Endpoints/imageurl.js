function isimageurl(url) {
    return /^(https?:\/\/\S+|data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+)$/i.test(url)
}
module.exports = isimageurl
