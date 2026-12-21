function isimageurl(url) {
    return /^https?:\/\/\S+\.(png|jpe?g|gif|webp|avif)(\?\S*)?$/i.test(url)
}
module.exports = isimageurl
