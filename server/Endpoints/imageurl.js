function isimageurl(url) {
    return /^https?:\/\/\S+$/i.test(url)
}
module.exports = isimageurl
